import { Injectable } from '@nestjs/common';
import {
  disputeResolutionAbi,
  ESCROW_STATUS,
  feeManagerAbi,
  paymentTokenRegistryAbi,
  productRegistryAbi,
  tradeEscrowAbi,
  type Deployment,
} from '@trustchain/shared';
import { createPublicClient, defineChain, erc20Abi, http, type Address, type Hex, type PublicClient } from 'viem';
import { AppConfig } from '../config.js';

@Injectable()
export class ChainService {
  readonly client: PublicClient;
  readonly deployment: Deployment;
  readonly confirmations: number;
  private feeCache?: { value: number; at: number };
  private tokenCache?: { address: Address; symbol: string; decimals: number };

  constructor(config: AppConfig) {
    this.deployment = config.deployment;
    this.confirmations = config.env.CONFIRMATIONS;
    const chain = defineChain({
      id: config.deployment.chainId,
      name: `chain-${config.deployment.chainId}`,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [config.env.RPC_URL] } },
    });
    this.client = createPublicClient({ chain, transport: http(config.env.RPC_URL, { retryCount: 2, timeout: 10_000 }) });
  }

  /** Current time in seconds as contracts see it: never behind the latest block. */
  async now(): Promise<bigint> {
    const { timestamp } = await this.client.getBlock();
    const clock = BigInt(Math.floor(Date.now() / 1000));
    return timestamp > clock ? timestamp : clock;
  }

  async feeBps(): Promise<number> {
    if (this.feeCache && Date.now() - this.feeCache.at < 15_000) return this.feeCache.value;
    const value = await this.client.readContract({
      address: this.deployment.feeManager,
      abi: feeManagerAbi,
      functionName: 'feeBps',
    });
    this.feeCache = { value, at: Date.now() };
    return value;
  }

  async settlementToken() {
    if (this.tokenCache) return this.tokenCache;
    const address = this.deployment.settlementToken;
    const [symbol, decimals] = await Promise.all([
      this.client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
      this.client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    return (this.tokenCache = { address, symbol, decimals });
  }

  isSupportedToken(token: string) {
    return this.client.readContract({
      address: this.deployment.tokenRegistry,
      abi: paymentTokenRegistryAbi,
      functionName: 'isSupported',
      args: [token as Address],
    });
  }

  /** Reads escrow state straight from the contract. This, not the database, is authoritative for balances. */
  async liveEscrow(id: string) {
    const address = this.deployment.tradeEscrow;
    const [blockNumber, escrow, refundAvailableAt] = await Promise.all([
      this.client.getBlockNumber({ cacheTime: 0 }),
      this.client.readContract({ address, abi: tradeEscrowAbi, functionName: 'getEscrow', args: [id as Hex] }),
      this.client.readContract({ address, abi: tradeEscrowAbi, functionName: 'refundAvailableAt', args: [id as Hex] }),
    ]);
    return {
      blockNumber,
      status: ESCROW_STATUS[escrow.status]!,
      locked: escrow.locked,
      paidToSupplier: escrow.paidToSupplier,
      refundAvailableAt: new Date(Number(refundAvailableAt) * 1000),
    };
  }

  claimable(token: string, account: string) {
    return this.client.readContract({
      address: this.deployment.tradeEscrow,
      abi: tradeEscrowAbi,
      functionName: 'claimable',
      args: [token as Address, account as Address],
    });
  }

  liveBatch(batchId: string) {
    return this.client.readContract({
      address: this.deployment.productRegistry,
      abi: productRegistryAbi,
      functionName: 'getBatch',
      args: [batchId as Hex],
    });
  }

  liveDispute(id: string) {
    return this.client.readContract({
      address: this.deployment.disputeResolution,
      abi: disputeResolutionAbi,
      functionName: 'getDispute',
      args: [id as Hex],
    });
  }

}
