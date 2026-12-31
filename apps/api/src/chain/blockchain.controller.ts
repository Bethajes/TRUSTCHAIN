import { Controller, Get, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiTags } from '@nestjs/swagger';
import type { Hex } from 'viem';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import { ApiZodBody, ApiZodQuery, paged, pageQuery, skipTake, zHash, ZBody, ZQuery, type PageQuery } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ChainService } from './chain.service.js';

const DROPPED_AFTER_MS = 60 * 60 * 1000;

const submitted = z.object({
  hash: zHash,
  action: z.string().trim().min(1).max(60),
  tradeId: z.uuid().optional(),
});

/** Follows transactions that users sent from their wallets, so failures and drops are visible after a page reload. */
@Injectable()
export class TransactionTracker {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
  ) {}

  @Cron(CronExpression.EVERY_10_SECONDS, { waitForCompletion: true })
  async reconcile() {
    const pending = await this.prisma.submittedTransaction.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    if (pending.length === 0) return;
    const head = await this.chain.client.getBlockNumber({ cacheTime: 0 });
    for (const t of pending) {
      const receipt = await this.chain.client.getTransactionReceipt({ hash: t.hash as Hex }).catch((e: Error) => {
        if (e.name === 'TransactionReceiptNotFoundError') return null;
        throw e;
      });
      if (receipt) {
        if (head - receipt.blockNumber + 1n < BigInt(this.chain.confirmations)) continue;
        await this.prisma.submittedTransaction.update({
          where: { hash: t.hash },
          data: {
            status: receipt.status === 'success' ? 'CONFIRMED' : 'FAILED',
            blockNumber: receipt.blockNumber,
            resolvedAt: new Date(),
          },
        });
      } else if (Date.now() - t.createdAt.getTime() > DROPPED_AFTER_MS) {
        await this.prisma.submittedTransaction.update({
          where: { hash: t.hash },
          data: { status: 'DROPPED', resolvedAt: new Date() },
        });
      }
    }
  }
}

@ApiTags('blockchain')
@Controller()
export class BlockchainController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
  ) {}

  /** Chain id, contract addresses, fee and settlement token the web app must use. */
  @Public()
  @Get('config')
  async config() {
    return {
      ...this.chain.deployment,
      confirmations: this.chain.confirmations,
      feeBps: await this.chain.feeBps(),
      token: await this.chain.settlementToken(),
    };
  }

  /** Remembers a transaction the signed-in user sent. */
  @ApiZodBody(submitted)
  @Post('transactions')
  async submit(@CurrentUser() user: AuthUser, @ZBody(submitted) body: z.infer<typeof submitted>) {
    await this.prisma.submittedTransaction.createMany({ data: [{ ...body, userId: user.id }], skipDuplicates: true });
    return { hash: body.hash };
  }

  @ApiZodQuery(pageQuery)
  @Get('transactions')
  async list(@CurrentUser() user: AuthUser, @ZQuery(pageQuery) q: PageQuery) {
    const where = { userId: user.id };
    const [items, total] = await Promise.all([
      this.prisma.submittedTransaction.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.submittedTransaction.count({ where }),
    ]);
    return paged(items, total, q);
  }

  /** Raw on-chain history of one agreement, including events still waiting for confirmations. */
  @Public()
  @Get('agreements/:id/events')
  async events(@Param('id') id: string) {
    const key = zHash.safeParse(id);
    if (!key.success) throw new NotFoundException('Unknown agreement.');
    return this.prisma.blockchainEvent.findMany({
      where: { chainId: this.chain.deployment.chainId, args: { path: ['id'], equals: key.data } },
      orderBy: [{ blockNumber: 'asc' }, { logIndex: 'asc' }],
      take: 200,
    });
  }
}
