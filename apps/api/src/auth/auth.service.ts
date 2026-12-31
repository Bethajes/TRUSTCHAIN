import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { RoleName } from '@trustchain/shared';
import { createHash, randomBytes } from 'node:crypto';
import type { Hex } from 'viem';
import { generateSiweNonce, parseSiweMessage } from 'viem/siwe';
import { ChainService } from '../chain/chain.service.js';
import type { AuthUser } from '../common/http.js';
import { AppConfig } from '../config.js';
import { PrismaService } from '../prisma/prisma.service.js';

const NONCE_TTL_MS = 10 * 60 * 1000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
    private readonly config: AppConfig,
  ) {}

  get sessionMs() {
    return this.config.env.SESSION_TTL_HOURS * 3_600_000;
  }

  async createNonce() {
    const nonce = generateSiweNonce();
    await this.prisma.authNonce.create({ data: { nonce, expiresAt: new Date(Date.now() + NONCE_TTL_MS) } });
    return nonce;
  }

  /** Verifies a Sign-In with Ethereum message (EIP-4361) and opens a session. Returns the raw session token. */
  async signIn(message: string, signature: Hex): Promise<string> {
    const fields = parseSiweMessage(message);
    const { origin, host } = new URL(this.config.env.WEB_ORIGIN);
    const now = Date.now();
    if (
      !fields.address ||
      !fields.nonce ||
      fields.domain !== host ||
      !fields.uri ||
      URL.parse(fields.uri)?.origin !== origin ||
      fields.chainId !== this.chain.deployment.chainId ||
      (fields.expirationTime && fields.expirationTime.getTime() <= now) ||
      (fields.notBefore && fields.notBefore.getTime() > now)
    )
      throw new UnauthorizedException('The sign-in message is not valid for this site and network.');

    // Deleting first makes the nonce single-use, even for parallel requests.
    const { count } = await this.prisma.authNonce.deleteMany({
      where: { nonce: fields.nonce, expiresAt: { gt: new Date() } },
    });
    if (count !== 1) throw new UnauthorizedException('This sign-in request expired. Try again.');

    // Supports smart-contract wallets (ERC-1271 / ERC-6492) as well as ordinary ones.
    const valid = await this.chain.client.verifyMessage({ address: fields.address, message, signature });
    if (!valid) throw new UnauthorizedException('The signature does not match the wallet.');

    const address = fields.address.toLowerCase();
    const user = await this.prisma.user.upsert({ where: { address }, create: { address }, update: {} });
    await this.prisma.tradeParty.updateMany({ where: { address, userId: null }, data: { userId: user.id } });
    const token = randomBytes(32).toString('base64url');
    await this.prisma.session.create({
      data: { tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(now + this.sessionMs) },
    });
    return token;
  }

  async authenticate(token: string): Promise<AuthUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!session || session.expiresAt <= new Date()) return null;
    const grants = await this.prisma.roleGrant.findMany({ where: { address: session.user.address } });
    return {
      id: session.user.id,
      address: session.user.address,
      sessionId: session.id,
      roles: grants.map((g) => g.role as RoleName),
    };
  }

  signOut(sessionId: string) {
    return this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cleanUp() {
    const now = new Date();
    await this.prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
    await this.prisma.authNonce.deleteMany({ where: { expiresAt: { lt: now } } });
    await this.prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 86_400_000) } } });
  }
}
