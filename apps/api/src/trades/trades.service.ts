import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { agreementId, termsTypedData, toCode, tradeAgreementAbi, validateTerms, type Terms } from '@trustchain/shared';
import { randomBytes, randomInt } from 'node:crypto';
import { getAddress, hashTypedData, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import type { z } from 'zod';
import { publicBusiness } from '../businesses/businesses.controller.js';
import { ChainService } from '../chain/chain.service.js';
import type { AuthUser } from '../common/http.js';
import { paged, skipTake } from '../common/zod.js';
import { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { TradeStatus } from '../generated/prisma/enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { listQuery, OfferBody, OfferTerms, requestBody } from './trades.schemas.js';

const SIGNING_WINDOW_S = 7 * 86_400;
const NEGOTIABLE: TradeStatus[] = ['REQUESTED', 'NEGOTIATING'];

const include = {
  product: true,
  buyer: { select: publicBusiness },
  supplier: { select: publicBusiness },
  offers: { orderBy: { version: 'desc' }, include: { proposedBy: { select: { address: true } } } },
  parties: true,
  milestones: { orderBy: { index: 'asc' } },
  files: { orderBy: { createdAt: 'desc' }, include: { owner: { select: { address: true } } } },
  shipment: { include: { events: { orderBy: { occurredAt: 'desc' }, include: { file: { select: { id: true, name: true } } } } } },
  escrow: { include: { transactions: { orderBy: { blockNumber: 'desc' } }, dispute: { include: { evidence: true } } } },
} satisfies Prisma.TradeAgreementInclude;

/** JSON form of the signed terms: bigints as decimal strings. */
type StoredTerms = Omit<Terms, 'totalAmount' | 'fundingDeadline' | 'signatureDeadline' | 'milestones'> & {
  totalAmount: string;
  fundingDeadline: string;
  signatureDeadline: string;
  milestones: { kind: Hex; attestor: Address; amount: string; deadline: string }[];
};

export function reviveTerms(stored: unknown): Terms {
  const t = stored as StoredTerms;
  return {
    ...t,
    totalAmount: BigInt(t.totalAmount),
    fundingDeadline: BigInt(t.fundingDeadline),
    signatureDeadline: BigInt(t.signatureDeadline),
    milestones: t.milestones.map((m) => ({ ...m, amount: BigInt(m.amount), deadline: BigInt(m.deadline) })),
  };
}

const unix = (iso: string) => BigInt(Math.floor(new Date(iso).getTime() / 1000));

@Injectable()
export class TradesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  // ----------------------------------------------------------------- queries

  async list(user: AuthUser, q: z.infer<typeof listQuery>) {
    const where: Prisma.TradeAgreementWhereInput = {
      status: q.status,
      parties: { some: { address: user.address, role: q.role } },
    };
    const [items, total] = await Promise.all([
      this.prisma.tradeAgreement.findMany({
        where,
        include: {
          product: { select: { name: true, category: true } },
          buyer: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
          escrow: { select: { status: true, totalAmount: true, locked: true, paidToSupplier: true } },
          parties: { where: { address: user.address }, select: { role: true } },
        },
        orderBy: { updatedAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.tradeAgreement.count({ where }),
    ]);
    return paged(items, total, q);
  }

  /** Loads a trade the user takes part in. Outsiders get "not found", so trade ids leak nothing. */
  async get(id: string, user: AuthUser) {
    const trade = await this.prisma.tradeAgreement.findUnique({ where: { id }, include });
    const mine = trade?.parties.filter((p) => p.address === user.address) ?? [];
    if (!trade || (mine.length === 0 && !user.roles.includes('DISPUTE_MANAGER_ROLE'))) throw new NotFoundException('Trade not found.');
    const pendingEvents = trade.agreementId
      ? await this.prisma.blockchainEvent.findMany({
          where: { projectedAt: null, args: { path: ['id'], equals: trade.agreementId } },
          select: { name: true, txHash: true, blockNumber: true },
        })
      : [];
    return { ...trade, myRoles: mine.map((p) => p.role), pendingEvents };
  }

  private async requirePrincipal(id: string, user: AuthUser) {
    const trade = await this.prisma.tradeAgreement.findUnique({ where: { id }, include });
    const me = trade?.parties.find((p) => p.address === user.address && (p.role === 'BUYER' || p.role === 'SUPPLIER'));
    if (!trade) throw new NotFoundException('Trade not found.');
    if (!me) {
      if (trade.parties.some((p) => p.address === user.address))
        throw new ForbiddenException('Only the buyer and the supplier can do this.');
      throw new NotFoundException('Trade not found.');
    }
    const other = trade.parties.find((p) => p.role === (me.role === 'BUYER' ? 'SUPPLIER' : 'BUYER'))!;
    return { trade, me, other };
  }

  // ------------------------------------------------------------- negotiation

  async request(user: AuthUser, body: z.infer<typeof requestBody>) {
    const [buyer, product] = await Promise.all([
      this.prisma.business.findUnique({ where: { ownerId: user.id } }),
      this.prisma.product.findUnique({ where: { id: body.productId }, include: { business: { include: { owner: true } } } }),
    ]);
    if (!buyer || (buyer.type !== 'BUYER' && buyer.type !== 'BOTH')) throw new ForbiddenException('Create a buyer business profile first.');
    if (!product?.active) throw new NotFoundException('This product is no longer listed.');
    if (product.business.ownerId === user.id) throw new BadRequestException('You cannot buy from your own business.');
    if (product.minQuantity.gt(body.quantity))
      throw new BadRequestException(`The minimum order is ${product.minQuantity} ${product.unit}.`);
    if (product.available.lt(body.quantity)) throw new BadRequestException(`Only ${product.available} ${product.unit} are available.`);

    const trade = await this.prisma.tradeAgreement.create({
      data: {
        reference: `TC-${new Date().getUTCFullYear()}-${randomInt(36 ** 6)
          .toString(36)
          .toUpperCase()
          .padStart(6, '0')}`,
        productId: product.id,
        buyerId: buyer.id,
        supplierId: product.businessId,
        quantity: body.quantity,
        unit: product.unit,
        message: body.message,
        parties: {
          create: [
            { address: user.address, role: 'BUYER', userId: user.id },
            { address: product.business.owner.address, role: 'SUPPLIER', userId: product.business.ownerId },
          ],
        },
      },
    });
    await this.notifications.notifyUsers([product.business.ownerId], {
      title: `${trade.reference}: new trade request`,
      body: `${buyer.name} asks for ${body.quantity} ${product.unit} of ${product.name}.`,
      link: `/trades/${trade.id}`,
      dedupeKey: `request:${trade.id}`,
    });
    return trade;
  }

  /** Adds a new version of the terms. Either side can counter until an offer is accepted. */
  async offer(user: AuthUser, id: string, body: OfferBody) {
    const { trade, me, other } = await this.requirePrincipal(id, user);
    const { message, ...terms } = body;
    await this.checkTerms(terms, trade);
    const offer = await this.prisma.$transaction(async (tx) => {
      const reopened = await this.reopenIfExpired(tx, trade);
      const { count } = await tx.tradeAgreement.updateMany({
        where: { id, status: { in: NEGOTIABLE } },
        data: { status: 'NEGOTIATING' },
      });
      if (count !== 1 && !reopened) throw new ConflictException('These terms can no longer be changed.');
      await tx.tradeOffer.updateMany({ where: { tradeId: id, status: 'OPEN' }, data: { status: 'SUPERSEDED' } });
      const last = await tx.tradeOffer.findFirst({ where: { tradeId: id }, orderBy: { version: 'desc' } });
      return tx.tradeOffer.create({
        data: { tradeId: id, version: (last?.version ?? 0) + 1, proposedById: user.id, terms, message },
      });
    });
    await this.notifyParty(
      other.userId,
      trade,
      `offer:${offer.id}`,
      'new offer',
      `The ${me.role.toLowerCase()} proposed version ${offer.version} of the terms.`,
    );
    return offer;
  }

  /** Terms that were never registered can be renegotiated once their signatures can no longer be used. */
  private async reopenIfExpired(tx: Prisma.TransactionClient, trade: { id: string; status: TradeStatus; signedTerms: unknown }) {
    if (trade.status !== 'AWAITING_SIGNATURES' && trade.status !== 'SIGNED') return false;
    if (reviveTerms(trade.signedTerms).signatureDeadline >= (await this.chain.now()))
      throw new ConflictException('These terms are accepted. They can be renegotiated after the signing deadline.');
    const { count } = await tx.tradeAgreement.updateMany({
      where: { id: trade.id, status: trade.status },
      data: { status: 'NEGOTIATING', agreementId: null, signedTerms: undefined },
    });
    await tx.tradeMilestone.deleteMany({ where: { tradeId: trade.id } });
    await tx.tradeParty.deleteMany({ where: { tradeId: trade.id, role: { in: ['ATTESTOR', 'ARBITRATOR'] } } });
    await tx.tradeParty.updateMany({ where: { tradeId: trade.id }, data: { signature: null, signedAt: null } });
    return count === 1;
  }

  async accept(user: AuthUser, id: string, version: number) {
    const { trade, me, other } = await this.requirePrincipal(id, user);
    const offer = trade.offers[0];
    if (!offer || offer.status !== 'OPEN' || trade.status !== 'NEGOTIATING')
      throw new ConflictException('There is no open offer to accept.');
    if (offer.version !== version) throw new ConflictException('The offer changed. Review the latest version.');
    if (offer.proposedById === user.id) throw new ForbiddenException('The other party must accept your offer.');
    const terms = offer.terms as unknown as OfferTerms;
    const { attestors } = await this.checkTerms(terms, trade);

    // The commercial terms are hashed on-chain through this document, but the document itself stays private.
    const document = Buffer.from(
      JSON.stringify(
        {
          reference: trade.reference,
          version: offer.version,
          product: { name: trade.product.name, code: trade.product.productCode, origin: trade.product.origin, grade: trade.product.grade },
          buyer: { name: trade.buyer.name, wallet: trade.buyer.owner.address },
          supplier: { name: trade.supplier.name, wallet: trade.supplier.owner.address },
          unit: trade.unit,
          terms,
        },
        null,
        2,
      ),
    );
    const file = await this.files.store(user.id, `${trade.reference}-agreement-v${offer.version}.json`, document, 'PRIVATE', trade.id);
    const built = await this.buildTerms(terms, trade, file.contentHash as Hex);
    const users = await this.prisma.user.findMany({
      where: { address: { in: [...attestors, terms.arbitrator ?? ''] } },
    });
    const userId = (address: string) => users.find((u) => u.address === address)?.id;

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.tradeOffer.updateMany({ where: { id: offer.id, status: 'OPEN' }, data: { status: 'ACCEPTED' } });
      const moved = await tx.tradeAgreement.updateMany({
        where: { id, status: 'NEGOTIATING' },
        data: {
          status: 'AWAITING_SIGNATURES',
          quantity: terms.quantity,
          agreementId: agreementId(built),
          signedTerms: JSON.parse(JSON.stringify(built)) as Prisma.InputJsonValue,
        },
      });
      if (claimed.count !== 1 || moved.count !== 1) throw new ConflictException('The trade changed. Reload the page.');
      await tx.tradeMilestone.createMany({
        data: terms.milestones.map((m, index) => ({ ...m, deadline: new Date(m.deadline), tradeId: id, index })),
      });
      await tx.tradeParty.createMany({
        data: [
          ...attestors.map((address) => ({ tradeId: id, address, role: 'ATTESTOR' as const, userId: userId(address) })),
          ...(terms.arbitrator
            ? [{ tradeId: id, address: terms.arbitrator, role: 'ARBITRATOR' as const, userId: userId(terms.arbitrator) }]
            : []),
        ],
      });
    });
    await this.notifyParty(
      other.userId,
      trade,
      `accept:${offer.id}`,
      'offer accepted',
      `The ${me.role.toLowerCase()} accepted version ${offer.version}. Both parties can now sign.`,
    );
    return this.get(id, user);
  }

  /** Ends a negotiation. After signing, an agreement can only be ended on-chain. */
  async close(user: AuthUser, id: string) {
    const { trade, me, other } = await this.requirePrincipal(id, user);
    const status = me.role === 'SUPPLIER' ? 'DECLINED' : 'CANCELLED';
    const { count } = await this.prisma.tradeAgreement.updateMany({
      where: { id, status: { in: NEGOTIABLE } },
      data: { status },
    });
    if (count !== 1) throw new ConflictException('This trade can no longer be withdrawn here.');
    await this.notifyParty(other.userId, trade, `close:${id}`, status.toLowerCase(), `The ${me.role.toLowerCase()} ended the negotiation.`);
    return { status };
  }

  // ----------------------------------------------------------------- signing

  async signingData(user: AuthUser, id: string) {
    const trade = await this.get(id, user);
    if (!trade.signedTerms) throw new ConflictException('Accept an offer first.');
    const signature = (role: string) => trade.parties.find((p) => p.role === role)?.signature ?? null;
    return {
      agreementId: trade.agreementId,
      chainId: this.chain.deployment.chainId,
      verifyingContract: this.chain.deployment.tradeAgreement,
      terms: trade.signedTerms,
      buyerSignature: signature('BUYER'),
      supplierSignature: signature('SUPPLIER'),
    };
  }

  async sign(user: AuthUser, id: string, signature: Hex) {
    const { trade, me, other } = await this.requirePrincipal(id, user);
    if (trade.status !== 'AWAITING_SIGNATURES') throw new ConflictException('This trade is not waiting for signatures.');
    const terms = reviveTerms(trade.signedTerms);
    if (terms.signatureDeadline < (await this.chain.now()))
      throw new ConflictException('The signing deadline has passed. Send a new offer.');
    const { chainId, tradeAgreement } = this.chain.deployment;
    // verifyHash also accepts smart-contract wallets (ERC-1271), like the contract does.
    const valid = await this.chain.client.verifyHash({
      address: user.address as Address,
      hash: hashTypedData(termsTypedData(chainId, tradeAgreement, terms)),
      signature,
    });
    if (!valid) throw new BadRequestException('The signature does not match these terms and your wallet.');

    const complete = await this.prisma.$transaction(async (tx) => {
      // Locks the trade row so two parallel signatures cannot both miss that the set is complete.
      await tx.$queryRaw`SELECT id FROM "TradeAgreement" WHERE id = ${id}::uuid FOR UPDATE`;
      await tx.tradeParty.update({
        where: { tradeId_address_role: { tradeId: id, address: user.address, role: me.role } },
        data: { signature, signedAt: new Date() },
      });
      const missing = await tx.tradeParty.count({
        where: { tradeId: id, role: { in: ['BUYER', 'SUPPLIER'] }, signature: null },
      });
      if (missing > 0) return false;
      const { count } = await tx.tradeAgreement.updateMany({
        where: { id, status: 'AWAITING_SIGNATURES' },
        data: { status: 'SIGNED' },
      });
      return count === 1;
    });
    await this.notifyParty(
      other.userId,
      trade,
      `sign:${trade.agreementId}:${me.role}`,
      'terms signed',
      complete
        ? 'Both parties signed. The agreement can be registered on-chain.'
        : `The ${me.role.toLowerCase()} signed. Your signature is needed.`,
    );
    return { complete };
  }

  // ----------------------------------------------------------------- helpers

  private async checkTerms(
    terms: OfferTerms,
    trade: { parties: { address: string; role: string }[]; product: { available: Prisma.Decimal } },
  ) {
    const buyer = trade.parties.find((p) => p.role === 'BUYER')!.address;
    const supplier = trade.parties.find((p) => p.role === 'SUPPLIER')!.address;
    if (Number(terms.quantity) <= 0) throw new BadRequestException('The quantity must be above zero.');
    if (trade.product.available.lt(terms.quantity)) throw new BadRequestException('The quantity is above the available stock.');
    const attestors = [...new Set(terms.milestones.map((m) => m.attestor))].filter((a) => a !== buyer && a !== supplier);
    const verifiers = await this.prisma.roleGrant.findMany({ where: { role: 'VERIFIER_ROLE', address: { in: attestors } } });
    const unknown = attestors.find((a) => !verifiers.some((v) => v.address === a));
    if (unknown) throw new BadRequestException(`${unknown} is not an accredited verifier.`);
    if (terms.arbitrator) {
      const arbitrator = await this.prisma.arbitrator.findUnique({ where: { address: terms.arbitrator } });
      if (!arbitrator?.active) throw new BadRequestException('Choose an accredited arbitrator.');
    }
    const now = await this.chain.now();
    const errors = validateTerms(this.toTerms(terms, buyer, supplier, { now, feeBps: 0, documentHash: zeroHash, salt: zeroHash }), now);
    if (errors.length) throw new BadRequestException({ message: errors.join(' '), details: errors });
    return { attestors };
  }

  private toTerms(t: OfferTerms, buyer: string, supplier: string, x: { now: bigint; feeBps: number; documentHash: Hex; salt: Hex }): Terms {
    const fundingDeadline = unix(t.fundingDeadline);
    const window = x.now + BigInt(SIGNING_WINDOW_S);
    return {
      buyer: getAddress(buyer),
      supplier: getAddress(supplier),
      token: getAddress(this.chain.deployment.settlementToken),
      totalAmount: BigInt(t.totalAmount),
      feeBps: x.feeBps,
      challengePeriod: t.challengePeriodHours * 3600,
      fundingDeadline,
      signatureDeadline: fundingDeadline < window ? fundingDeadline : window,
      arbitrator: t.arbitrator ? getAddress(t.arbitrator) : zeroAddress,
      documentHash: x.documentHash,
      salt: x.salt,
      milestones: t.milestones.map((m) => ({
        kind: toCode(m.kind),
        attestor: getAddress(m.attestor),
        amount: BigInt(m.amount),
        deadline: unix(m.deadline),
      })),
    };
  }

  private async buildTerms(t: OfferTerms, trade: { parties: { address: string; role: string }[] }, documentHash: Hex) {
    const terms = this.toTerms(
      t,
      trade.parties.find((p) => p.role === 'BUYER')!.address,
      trade.parties.find((p) => p.role === 'SUPPLIER')!.address,
      { now: await this.chain.now(), feeBps: await this.chain.feeBps(), documentHash, salt: `0x${randomBytes(32).toString('hex')}` },
    );
    // Guards against any drift between the off-chain encoder and the deployed contract.
    const onChain = await this.chain.client.readContract({
      address: this.chain.deployment.tradeAgreement,
      abi: tradeAgreementAbi,
      functionName: 'hashTerms',
      args: [terms],
    });
    if (onChain !== agreementId(terms)) throw new Error('Terms hash differs from the deployed contract.');
    return terms;
  }

  private async notifyParty(
    userId: string | null,
    trade: { id: string; reference: string },
    dedupeKey: string,
    what: string,
    body: string,
  ) {
    if (userId)
      await this.notifications.notifyUsers([userId], {
        title: `${trade.reference}: ${what}`,
        body,
        link: `/trades/${trade.id}`,
        dedupeKey,
      });
  }
}
