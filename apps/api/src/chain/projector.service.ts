import { reopenNegotiation } from '../trades/reopen.js';
import { Injectable, Logger } from '@nestjs/common';
import { ESCROW_STATUS, fromCode, ROLE_NAMES, type EscrowStatusName } from '@trustchain/shared';
import { keccak256, toHex, zeroHash, type Hex } from 'viem';
import type { BlockchainEvent } from '../generated/prisma/client.js';
import type { TradeStatus } from '../generated/prisma/enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { Tx } from '../prisma/prisma.service.js';
import { ChainService } from './chain.service.js';

type Args = Record<string, string> & { passed?: unknown };
interface Ctx {
  tx: Tx;
  e: BlockchainEvent;
  a: Args;
}

const ROLE_BY_HASH = new Map<string, string>(
  ROLE_NAMES.map((name) => [name === 'DEFAULT_ADMIN_ROLE' ? zeroHash : keccak256(toHex(name)), name]),
);
const CHAIN_STATUSES: TradeStatus[] = ['AWAITING_FUNDING', 'ACTIVE', 'DISPUTED', 'COMPLETED', 'REFUNDED', 'SETTLED', 'CANCELLED'];
const CLOSED_FUNDED: EscrowStatusName[] = ['COMPLETED', 'REFUNDED', 'SETTLED'];
const CLOSED_TEXT: Record<string, string> = {
  COMPLETED: 'Every milestone is paid and the trade is complete.',
  REFUNDED: 'The trade was closed and unearned funds were returned to the buyer.',
  SETTLED: 'The trade was settled and the escrow is closed.',
  CANCELLED: 'The agreement was cancelled before funding.',
};

/** Applies confirmed contract events to the read model. Handlers must stay deterministic: events can be replayed. */
@Injectable()
export class ProjectorService {
  private readonly logger = new Logger(ProjectorService.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly chain: ChainService,
  ) {}

  /** Clears everything derived from the chain. Off-chain data stays. */
  async reset(tx: Tx) {
    await tx.rating.deleteMany();
    await tx.reputationRecord.deleteMany();
    await tx.arbitrator.deleteMany();
    await tx.roleGrant.deleteMany();
    await tx.disputeEvidence.deleteMany();
    await tx.dispute.deleteMany();
    await tx.verificationAttestation.deleteMany();
    await tx.custodyTransfer.deleteMany();
    await tx.productDocument.deleteMany();
    await tx.productBatch.deleteMany();
    await tx.escrowTransaction.deleteMany();
    await tx.escrow.deleteMany();
    const onChain = { agreementId: { not: null }, status: { in: CHAIN_STATUSES } };
    await tx.tradeMilestone.updateMany({
      where: { trade: onChain },
      data: { status: 'PENDING', attestedAt: null, evidenceHash: null, attestTxHash: null, releasedAt: null },
    });
    await tx.tradeAgreement.updateMany({ where: onChain, data: { status: 'SIGNED' } });
  }

  async apply(e: BlockchainEvent, tx: Tx) {
    const handler = this.handlers[`${e.contract}.${e.name}`];
    if (handler) await handler({ e, tx, a: e.args as unknown as Args });
    else this.logger.debug(`No projection for ${e.contract}.${e.name}`);
  }

  private async setTradeStatus({ tx, e, a }: Ctx, status: TradeStatus, title: string, body: string) {
    const trade = await tx.tradeAgreement.findUnique({ where: { agreementId: a.id }, include: { parties: true } });
    if (!trade) return;
    await tx.tradeAgreement.update({ where: { id: trade.id }, data: { status } });
    await this.notifyParties({ tx, e, a }, title, body);
  }

  private async notifyParties({ tx, e, a }: Ctx, title: string, body: string, extra: string[] = []) {
    const trade = await tx.tradeAgreement.findUnique({ where: { agreementId: a.id }, include: { parties: true } });
    if (!trade) return;
    const recipients = trade.parties.filter((p) => p.role === 'BUYER' || p.role === 'SUPPLIER').map((p) => p.address);
    await this.notifications.notifyAddresses(tx, [...recipients, ...extra], {
      title: `${trade.reference}: ${title}`,
      body,
      link: `/trades/${trade.id}`,
      dedupeKey: e.id,
      createdAt: e.blockTime,
    });
  }

  private async bumpReputation(tx: Tx, address: string, data: Record<string, { increment: number | string }>) {
    await tx.reputationRecord.upsert({ where: { address }, create: { address }, update: {} });
    await tx.reputationRecord.update({ where: { address }, data });
  }

  private readonly handlers: Record<string, (c: Ctx) => Promise<void>> = {
    // ------------------------------------------------------------------ roles
    'RoleManager.RoleGranted': async ({ tx, a, e }) => {
      const role = ROLE_BY_HASH.get(a.role!);
      if (!role) return;
      const key = { role, address: a.account! };
      await tx.roleGrant.upsert({ where: { role_address: key }, create: { ...key, grantedAt: e.blockTime }, update: {} });
      if (role === 'ARBITRATOR_ROLE')
        await tx.arbitrator.upsert({
          where: { address: a.account },
          create: { address: a.account!, active: true },
          update: { active: true },
        });
    },
    'RoleManager.RoleRevoked': async ({ tx, a }) => {
      const role = ROLE_BY_HASH.get(a.role!);
      if (!role) return;
      await tx.roleGrant.deleteMany({ where: { role, address: a.account } });
      if (role === 'ARBITRATOR_ROLE') await tx.arbitrator.updateMany({ where: { address: a.account }, data: { active: false } });
    },

    // -------------------------------------------------------------- agreement
    'TradeAgreement.AgreementCreated': async (c) => {
      const { tx, a, e } = c;
      const trade = await tx.tradeAgreement.findUnique({ where: { agreementId: a.id } });
      await tx.escrow.create({
        data: {
          agreementId: a.id!,
          tradeId: trade?.id,
          buyer: a.buyer!,
          supplier: a.supplier!,
          token: a.token!,
          totalAmount: a.totalAmount!,
          createdAt: e.blockTime,
        },
      });
      await this.setTradeStatus(c, 'AWAITING_FUNDING', 'Agreement registered', 'The buyer can now fund the escrow.');
    },
    'TradeAgreement.TermsRevoked': async (c) => {
      const { tx, a } = c;
      // Anyone can emit this event for any id. It matters only when a principal revokes unregistered terms.
      const trade = await tx.tradeAgreement.findUnique({ where: { agreementId: a.id }, include: { parties: true } });
      if (!trade || !['AWAITING_SIGNATURES', 'SIGNED'].includes(trade.status)) return;
      if (!trade.parties.some((p) => p.address === a.signer && (p.role === 'BUYER' || p.role === 'SUPPLIER'))) return;
      await this.notifyParties(c, 'Signature withdrawn', 'The accepted terms are no longer valid. Either party can send a new offer.');
      await reopenNegotiation(tx, trade);
    },
    'TradeAgreement.MilestoneAttested': async (c) => {
      const { tx, a, e } = c;
      const index = Number(a.index);
      const passed = Boolean(a.passed);
      await tx.verificationAttestation.create({
        data: {
          id: e.id,
          subject: 'MILESTONE',
          subjectId: a.id!,
          milestoneIndex: index,
          attestor: a.attestor!,
          passed,
          evidenceHash: a.evidenceHash!,
          txHash: e.txHash,
          attestedAt: e.blockTime,
        },
      });
      await tx.tradeMilestone.updateMany({
        where: { trade: { agreementId: a.id }, index },
        data: {
          status: passed ? 'PASSED' : 'FAILED',
          attestedAt: e.blockTime,
          evidenceHash: a.evidenceHash,
          attestTxHash: e.txHash,
        },
      });
      const next = passed ? await tx.tradeMilestone.findFirst({ where: { trade: { agreementId: a.id }, index: index + 1 } }) : null;
      await this.notifyParties(
        c,
        `Milestone ${index + 1} ${passed ? 'confirmed' : 'failed'}`,
        passed ? 'The next step can start.' : 'It can still be confirmed before its deadline, or either party can open a dispute.',
        next ? [next.attestor] : [],
      );
    },

    // ----------------------------------------------------------------- escrow
    'TradeEscrow.EscrowFunded': async (c) => {
      const { tx, a, e } = c;
      await tx.escrow.update({
        where: { agreementId: a.id },
        data: { status: 'ACTIVE', locked: a.amount, fundedAt: e.blockTime },
      });
      await this.ledger(c, 'DEPOSIT', a.buyer!, a.token!, a.amount!);
      await this.setTradeStatus(c, 'ACTIVE', 'Escrow funded', 'The full amount is locked in escrow. Work can start.');
      const first = await tx.tradeMilestone.findFirst({ where: { trade: { agreementId: a.id }, index: 0 } });
      if (first) await this.notifyParties(c, 'Escrow funded', 'The first milestone is waiting for confirmation.', [first.attestor]);
    },
    'TradeEscrow.MilestoneReleased': async (c) => {
      const { tx, a, e } = c;
      const escrow = await tx.escrow.update({
        where: { agreementId: a.id },
        data: {
          locked: { decrement: a.gross },
          paidToSupplier: { increment: a.gross },
          fees: { increment: a.fee },
          // The contract voids open settlement offers when the locked amount changes.
          offerBy: null,
          offerAmount: null,
        },
      });
      const net = (BigInt(a.gross!) - BigInt(a.fee!)).toString();
      await this.ledger(c, 'RELEASE', escrow.supplier, escrow.token, net, Number(a.index));
      await tx.tradeMilestone.updateMany({
        where: { trade: { agreementId: a.id }, index: Number(a.index) },
        data: { releasedAt: e.blockTime },
      });
      await this.notifyParties(c, `Milestone ${Number(a.index) + 1} paid`, 'The supplier can withdraw the released amount.');
    },
    'TradeEscrow.EscrowDisputed': async (c) => {
      await c.tx.escrow.update({ where: { agreementId: c.a.id }, data: { status: 'DISPUTED' } });
      await this.setTradeStatus(c, 'DISPUTED', 'Dispute opened', 'Payments are frozen until the dispute is resolved.');
    },
    'TradeEscrow.SettlementOffered': async (c) => {
      const { tx, a } = c;
      await tx.escrow.update({
        where: { agreementId: a.id },
        data: { offerBy: a.proposer, offerAmount: a.supplierAmount },
      });
      await this.notifyParties(c, 'Settlement offered', 'Review the offer on the trade page.');
    },
    'TradeEscrow.EscrowClosed': async (c) => {
      const { tx, a, e } = c;
      const status = ESCROW_STATUS[Number(a.status)]!;
      const escrow = await tx.escrow.update({
        where: { agreementId: a.id },
        data: {
          status,
          locked: 0,
          paidToSupplier: { increment: a.toSupplier },
          refundedToBuyer: { increment: a.toBuyer },
          fees: { increment: a.fee },
          closedAt: e.blockTime,
          offerBy: null,
          offerAmount: null,
        },
      });
      const net = BigInt(a.toSupplier!) - BigInt(a.fee!);
      if (net > 0n) await this.ledger(c, 'SETTLEMENT', escrow.supplier, escrow.token, net.toString());
      if (a.toBuyer !== '0') await this.ledger(c, 'REFUND', escrow.buyer, escrow.token, a.toBuyer!);
      if (status === 'REFUNDED' || status === 'COMPLETED')
        await tx.tradeMilestone.updateMany({
          where: { trade: { agreementId: a.id }, status: 'PASSED', releasedAt: null, amount: { gt: 0 } },
          data: { releasedAt: e.blockTime },
        });
      // A dispute that was not executed or timed out ended because the parties settled themselves.
      await tx.dispute.updateMany({
        where: { agreementId: a.id, status: { in: ['OPEN', 'DECIDED'] } },
        data: { status: 'WITHDRAWN', closedAt: e.blockTime },
      });
      await this.setTradeStatus(c, status as TradeStatus, 'Trade closed', CLOSED_TEXT[status]!);
    },
    'TradeEscrow.Withdrawn': async (c) => {
      const { tx, a, e } = c;
      await tx.escrowTransaction.create({
        data: {
          id: e.id,
          kind: 'WITHDRAWAL',
          account: a.account!,
          token: a.token!,
          amount: a.amount!,
          txHash: e.txHash,
          blockNumber: e.blockNumber,
          occurredAt: e.blockTime,
        },
      });
    },

    // --------------------------------------------------------------- disputes
    'DisputeResolution.DisputeOpened': async (c) => {
      const { tx, a, e } = c;
      await tx.dispute.create({ data: { agreementId: a.id!, openedBy: a.openedBy!, openedAt: e.blockTime } });
      await this.evidence(c, a.openedBy!);
    },
    'DisputeResolution.EvidenceSubmitted': async (c) => this.evidence(c, c.a.party!),
    'DisputeResolution.ArbitratorAssigned': async (c) => {
      const { tx, a, e } = c;
      await tx.dispute.update({
        where: { agreementId: a.id },
        data: { arbitrator: a.arbitrator, assignedAt: e.blockTime },
      });
      await tx.arbitrator.updateMany({ where: { address: a.arbitrator }, data: { assigned: { increment: 1 } } });
      const trade = await tx.tradeAgreement.findUnique({ where: { agreementId: a.id } });
      if (trade) {
        const user = await tx.user.findUnique({ where: { address: a.arbitrator } });
        await tx.tradeParty.upsert({
          where: { tradeId_address_role: { tradeId: trade.id, address: a.arbitrator!, role: 'ARBITRATOR' } },
          create: { tradeId: trade.id, address: a.arbitrator!, role: 'ARBITRATOR', userId: user?.id },
          update: {},
        });
      }
      await this.notifyParties(c, 'Arbitrator assigned', 'The arbitrator can now review the evidence.', [a.arbitrator!]);
    },
    'DisputeResolution.DisputeDecided': async (c) => {
      const { tx, a, e } = c;
      await tx.dispute.update({
        where: { agreementId: a.id },
        data: {
          status: 'DECIDED',
          supplierBps: Number(a.supplierBps),
          decisionHash: a.decisionHash,
          decidedAt: e.blockTime,
        },
      });
      await tx.arbitrator.updateMany({ where: { address: a.arbitrator }, data: { decided: { increment: 1 } } });
      await this.notifyParties(
        c,
        'Dispute decided',
        Number(a.round) === 1 ? 'Either party can appeal once within 3 days.' : 'This decision is final.',
      );
    },
    'DisputeResolution.DisputeAppealed': async (c) => {
      await c.tx.dispute.update({
        where: { agreementId: c.a.id },
        data: { status: 'OPEN', round: 2, arbitrator: null, assignedAt: null, supplierBps: null, decisionHash: null, decidedAt: null },
      });
      await this.notifyParties(c, 'Decision appealed', 'A different arbitrator will make the final decision.');
    },
    'DisputeResolution.DisputeExecuted': async ({ tx, a, e }) => {
      await tx.dispute.update({ where: { agreementId: a.id }, data: { status: 'EXECUTED', closedAt: e.blockTime } });
    },
    'DisputeResolution.DisputeTimedOut': async ({ tx, a, e }) => {
      await tx.dispute.update({ where: { agreementId: a.id }, data: { status: 'TIMED_OUT', closedAt: e.blockTime } });
    },

    // ------------------------------------------------------------- reputation
    'ReputationRegistry.OutcomeRecorded': async ({ tx, a }) => {
      const status = ESCROW_STATUS[Number(a.outcome)]!;
      const pair = [a.buyer!, a.supplier!];
      const field = status.toLowerCase();
      const data: Record<string, { increment: number | string }> = { [field]: { increment: 1 } };
      if (CLOSED_FUNDED.includes(status)) {
        if (a.token === this.chain.deployment.settlementToken.toLowerCase()) data.volume = { increment: a.paid! };
        const earlier = await tx.escrow.count({
          where: {
            agreementId: { not: a.id },
            buyer: { in: pair },
            supplier: { in: pair },
            status: { in: CLOSED_FUNDED },
          },
        });
        if (earlier === 0) data.uniqueCounterparties = { increment: 1 };
      }
      for (const address of pair) await this.bumpReputation(tx, address, data);
    },
    'ReputationRegistry.Rated': async ({ tx, a, e }) => {
      await tx.rating.create({
        data: {
          id: e.id,
          agreementId: a.id!,
          rater: a.rater!,
          subject: a.subject!,
          score: Number(a.score),
          commentHash: a.commentHash!,
          txHash: e.txHash,
          ratedAt: e.blockTime,
        },
      });
      await this.bumpReputation(tx, a.subject!, {
        ratingCount: { increment: 1 },
        ratingSum: { increment: Number(a.score) },
      });
    },

    // --------------------------------------------------------------- products
    'ProductRegistry.BatchRegistered': async ({ tx, a, e }) => {
      await tx.productBatch.create({
        data: {
          batchId: a.batchId!,
          batchRef: a.batchRef!,
          supplier: a.supplier!,
          custodian: a.supplier!,
          agreementId: a.agreementId === zeroHash ? null : a.agreementId,
          productCode: safeCode(a.productCode!),
          originCode: safeCode(a.originCode!),
          metadataHash: a.metadataHash!,
          metadataUri: a.metadataURI!,
          txHash: e.txHash,
          createdAt: e.blockTime,
        },
      });
    },
    'ProductRegistry.DocumentAdded': async ({ tx, a, e }) => {
      await tx.productDocument.create({
        data: {
          batchId: a.batchId!,
          docHash: a.docHash!,
          docType: safeCode(a.docType!),
          uri: a.uri!,
          addedBy: a.addedBy!,
          txHash: e.txHash,
          addedAt: e.blockTime,
        },
      });
    },
    'ProductRegistry.InspectionAttested': async ({ tx, a, e }) => {
      await tx.verificationAttestation.create({
        data: {
          id: e.id,
          subject: 'BATCH',
          subjectId: a.batchId!,
          attestor: a.inspector!,
          passed: Boolean(a.passed),
          evidenceHash: a.reportHash!,
          uri: a.uri,
          txHash: e.txHash,
          attestedAt: e.blockTime,
        },
      });
    },
    'ProductRegistry.CustodyOffered': async ({ tx, a, e }) => {
      const batch = await tx.productBatch.update({ where: { batchId: a.batchId }, data: { offeredTo: a.to } });
      await this.notifications.notifyAddresses(tx, [a.to!], {
        title: `Custody of batch ${batch.batchRef} offered to you`,
        body: 'Accept it once you have received the goods.',
        link: `/batches/${batch.batchId}`,
        dedupeKey: e.id,
        createdAt: e.blockTime,
      });
    },
    'ProductRegistry.CustodyAccepted': async ({ tx, a, e }) => {
      await tx.productBatch.update({ where: { batchId: a.batchId }, data: { custodian: a.to, offeredTo: null } });
      await tx.custodyTransfer.create({
        data: {
          id: e.id,
          batchId: a.batchId!,
          from: a.from!,
          to: a.to!,
          conditionHash: a.conditionHash!,
          txHash: e.txHash,
          occurredAt: e.blockTime,
        },
      });
    },
    'ProductRegistry.BatchRecalled': async ({ tx, a }) => {
      await tx.productBatch.update({ where: { batchId: a.batchId }, data: { status: 'RECALLED' } });
    },
  };

  private async ledger(
    { tx, a, e }: Ctx,
    kind: 'DEPOSIT' | 'RELEASE' | 'SETTLEMENT' | 'REFUND',
    account: string,
    token: string,
    amount: string,
    milestoneIndex?: number,
  ) {
    await tx.escrowTransaction.create({
      data: {
        id: `${e.id}:${kind}`,
        agreementId: a.id!,
        kind,
        account,
        token,
        amount,
        milestoneIndex,
        txHash: e.txHash,
        blockNumber: e.blockNumber,
        occurredAt: e.blockTime,
      },
    });
  }

  private async evidence({ tx, a, e }: Ctx, submittedBy: string) {
    await tx.disputeEvidence.create({
      data: {
        id: e.id,
        agreementId: a.id!,
        submittedBy,
        evidenceHash: a.evidenceHash!,
        uri: a.evidenceURI!,
        txHash: e.txHash,
        submittedAt: e.blockTime,
      },
    });
  }
}

/** Codes are free-form bytes32 on-chain, and PostgreSQL text rejects NUL, so anything unprintable stays hex. */
function safeCode(value: string): string {
  const text = fromCode(value as Hex);
  return /^[\x20-\x7e]+$/.test(text) ? text : value;
}
