import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import {
  disputeResolutionAbi,
  feeManagerAbi,
  paymentTokenRegistryAbi,
  productRegistryAbi,
  reputationRegistryAbi,
  roleManagerAbi,
  tradeAgreementAbi,
  tradeEscrowAbi,
} from '@trustchain/shared';
import { decodeEventLog, type Abi, type Address, type Block } from 'viem';
import { AppConfig } from '../config.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { ChainService } from './chain.service.js';
import { ProjectorService } from './projector.service.js';

const LOCK_ID = 7_203_001;
const KEEP_BLOCKS = 512;

/**
 * Copies contract events into PostgreSQL in two steps:
 *  1. ingest: store raw events up to the chain head (visible as "pending");
 *  2. project: apply events that have enough confirmations to the read model, each in one transaction.
 * Block hashes are checked on every tick. A reorganisation drops the orphaned events and, if any of them had
 * already been projected, rebuilds the read model from the remaining events.
 */
@Injectable()
export class IndexerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IndexerService.name);
  private readonly abis: Map<string, { name: string; abi: Abi }>;
  private readonly chainId: number;
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;
  private failures = 0;
  readonly state = { head: 0n, indexed: 0n, lastError: null as string | null, lastSuccessAt: null as Date | null };

  constructor(
    private readonly config: AppConfig,
    private readonly chain: ChainService,
    private readonly prisma: PrismaService,
    private readonly projector: ProjectorService,
  ) {
    const d = chain.deployment;
    this.chainId = d.chainId;
    this.abis = new Map<string, { name: string; abi: Abi }>(
      (
        [
          ['RoleManager', d.roleManager, roleManagerAbi],
          ['PaymentTokenRegistry', d.tokenRegistry, paymentTokenRegistryAbi],
          ['FeeManager', d.feeManager, feeManagerAbi],
          ['TradeAgreement', d.tradeAgreement, tradeAgreementAbi],
          ['TradeEscrow', d.tradeEscrow, tradeEscrowAbi],
          ['ReputationRegistry', d.reputationRegistry, reputationRegistryAbi],
          ['DisputeResolution', d.disputeResolution, disputeResolutionAbi],
          ['ProductRegistry', d.productRegistry, productRegistryAbi],
        ] as [string, Address, Abi][]
      ).map(([name, address, abi]) => [address.toLowerCase(), { name, abi }]),
    );
  }

  onApplicationBootstrap() {
    if (this.config.env.INDEXER_ENABLED) this.schedule(0);
  }

  async onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick()
        .then(() => {
          this.failures = 0;
        })
        .catch((error: Error) => {
          this.failures++;
          this.state.lastError = error.message;
          this.logger.error(`Tick failed (${this.failures} in a row): ${error.message}`);
        })
        .finally(() => {
          const poll = this.config.env.INDEXER_POLL_MS;
          this.schedule(this.failures ? Math.min(poll * 2 ** this.failures, 60_000) : poll);
        });
    }, delay);
  }

  /** One full pass. Safe to run in several processes: every write re-checks the cursor under a lock. */
  async tick(): Promise<void> {
    const head = await this.chain.client.getBlockNumber({ cacheTime: 0 });
    this.state.head = head;
    await this.handleReorg();
    let from = await this.nextBlock();
    while (from <= head) {
      const to = min(from + BigInt(this.config.env.INDEXER_BATCH_BLOCKS) - 1n, head);
      if (!(await this.ingest(from, to))) return;
      from = to + 1n;
    }
    await this.project(head - BigInt(this.chain.confirmations) + 1n);
    this.state.indexed = from - 1n;
    this.state.lastError = null;
    this.state.lastSuccessAt = new Date();
  }

  private async nextBlock(tx: Tx = this.prisma): Promise<bigint> {
    const last = await tx.indexedBlock.findFirst({ where: { chainId: this.chainId }, orderBy: { number: 'desc' } });
    return last ? last.number + 1n : BigInt(this.chain.deployment.startBlock);
  }

  private async blockHash(number: bigint): Promise<string | null> {
    try {
      return (await this.chain.client.getBlock({ blockNumber: number })).hash;
    } catch (error) {
      if ((error as Error).name === 'BlockNotFoundError') return null;
      throw error;
    }
  }

  private async ingest(from: bigint, to: bigint): Promise<boolean> {
    // Reading the end block before and after the logs proves that all logs belong to one branch of the chain.
    const hash = await this.blockHash(to);
    const logs = await this.chain.client.getLogs({
      address: [...this.abis.keys()] as Address[],
      fromBlock: from,
      toBlock: to,
    });
    const blocks = new Map<bigint, Block>();
    for (const number of new Set(logs.map((l) => l.blockNumber))) {
      blocks.set(number, await this.chain.client.getBlock({ blockNumber: number }));
    }
    if (hash === null || (await this.blockHash(to)) !== hash) return false; // changed underneath us: next tick retries

    const rows: Prisma.BlockchainEventCreateManyInput[] = [];
    for (const log of logs) {
      const { name: contract, abi } = this.abis.get(log.address.toLowerCase())!;
      const decoded = decodeEventLog({ abi, data: log.data, topics: log.topics, strict: true });
      rows.push({
        id: `${this.chainId}:${log.transactionHash}:${log.logIndex}`,
        chainId: this.chainId,
        contract,
        name: decoded.eventName!,
        args: normalize(decoded.args) as Prisma.InputJsonValue,
        txHash: log.transactionHash,
        logIndex: log.logIndex,
        blockNumber: log.blockNumber,
        blockHash: log.blockHash,
        blockTime: new Date(Number(blocks.get(log.blockNumber)!.timestamp) * 1000),
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx);
      if ((await this.nextBlock(tx)) !== from) return false; // another process got here first
      await tx.blockchainEvent.createMany({ data: rows, skipDuplicates: true });
      await tx.indexedBlock.create({ data: { chainId: this.chainId, number: to, hash } });
      await tx.indexedBlock.deleteMany({ where: { chainId: this.chainId, number: { lt: to - BigInt(KEEP_BLOCKS) } } });
      return true;
    });
  }

  private async project(upTo: bigint) {
    for (;;) {
      const events = await this.prisma.blockchainEvent.findMany({
        where: { chainId: this.chainId, projectedAt: null, blockNumber: { lte: upTo } },
        orderBy: [{ blockNumber: 'asc' }, { logIndex: 'asc' }],
        take: 200,
      });
      if (events.length === 0) return;
      for (const event of events) {
        await this.prisma.$transaction(async (tx) => {
          await this.lock(tx);
          const { count } = await tx.blockchainEvent.updateMany({
            where: { id: event.id, projectedAt: null },
            data: { projectedAt: new Date() },
          });
          if (count === 1) await this.projector.apply(event, tx);
        });
      }
    }
  }

  private async handleReorg() {
    const known = await this.prisma.indexedBlock.findMany({
      where: { chainId: this.chainId },
      orderBy: { number: 'desc' },
    });
    if (known.length === 0) return;
    let ancestor = BigInt(this.chain.deployment.startBlock) - 1n;
    for (const block of known) {
      if ((await this.blockHash(block.number)) === block.hash) {
        ancestor = block.number;
        break;
      }
    }
    if (ancestor === known[0]!.number) return;
    this.logger.warn(`Chain reorganisation: rolling back from block ${known[0]!.number} to ${ancestor}`);
    await this.prisma.$transaction(
      async (tx) => {
        await this.lock(tx);
        const orphaned = { chainId: this.chainId, blockNumber: { gt: ancestor } };
        const projected = await tx.blockchainEvent.count({ where: { ...orphaned, projectedAt: { not: null } } });
        await tx.blockchainEvent.deleteMany({ where: orphaned });
        await tx.indexedBlock.deleteMany({ where: { chainId: this.chainId, number: { gt: ancestor } } });
        if (projected > 0) await this.resetProjections(tx);
      },
      { timeout: 60_000 },
    );
  }

  /** Rebuilds every chain-derived table from the stored events. */
  async rebuild() {
    await this.prisma.$transaction(
      async (tx) => {
        await this.lock(tx);
        await this.resetProjections(tx);
      },
      { timeout: 60_000 },
    );
  }

  private async resetProjections(tx: Tx) {
    await this.projector.reset(tx);
    await tx.blockchainEvent.updateMany({ where: { chainId: this.chainId }, data: { projectedAt: null } });
  }

  private lock(tx: Tx) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_ID})`;
  }
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);

/**
 * Turns decoded args into plain JSON: bigints become decimal strings and addresses lower case. NUL characters are
 * removed because PostgreSQL rejects them; otherwise anyone could stall the indexer with one crafted event string.
 */
export function normalize(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return /^0x[0-9a-fA-F]{40}$/.test(value) ? value.toLowerCase() : value.replaceAll('\0', '');
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]));
  return value;
}
