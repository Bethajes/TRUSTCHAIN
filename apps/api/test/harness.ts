import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { mockUSDCAbi, roleManagerAbi, termsTypedData, tradeAgreementAbi, tradeEscrowAbi } from '@trustchain/shared';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';
import {
  createTestClient,
  createWalletClient,
  getAddress,
  http,
  keccak256,
  publicActions,
  toHex,
  type Abi,
  type Account,
  type Address,
  type Hex,
} from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { createSiweMessage } from 'viem/siwe';
import { createApp } from '../dist/bootstrap.js';
import { IndexerService } from '../dist/chain/indexer.service.js';
import { AppConfig } from '../dist/config.js';
import { PrismaService } from '../dist/prisma/prisma.service.js';
import { reviveTerms } from '../dist/trades/trades.service.js';

const ADMIN_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://trustchain@localhost:5433/trustchain_test';
const MNEMONIC = 'test test test test test test test test test test test junk';
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
export const ORIGIN = 'http://localhost:3000';
export const usd = (n: number) => (BigInt(n) * 1_000_000n).toString();
export const inDays = (n: number, base = Date.now()) => new Date(base + n * 86_400_000).toISOString();

const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

export class Actor {
  cookie = '';
  constructor(
    readonly env: Harness,
    readonly account: Account,
  ) {}
  get address() {
    return this.account.address.toLowerCase();
  }

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const isForm = body instanceof FormData;
    const res = await fetch(`${this.env.url}/api/v1${path}`, {
      method,
      headers: { cookie: this.cookie, origin: ORIGIN, ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...headers },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  }
  /** Expects success and returns the body. */
  async call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.request(method, path, body);
    if (res.status >= 400) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  }
  get<T = any>(path: string) {
    return this.call<T>('GET', path);
  }
  post<T = any>(path: string, body: unknown = {}) {
    return this.call<T>('POST', path, body);
  }

  async siwe(overrides: Record<string, unknown> = {}) {
    const { nonce } = await this.post('/auth/nonce');
    const message = createSiweMessage({
      address: this.account.address,
      chainId: 31337,
      domain: 'localhost:3000',
      nonce,
      uri: ORIGIN,
      version: '1',
      ...overrides,
    });
    return { message, signature: await this.account.signMessage!({ message }) };
  }
  async signIn() {
    const res = await this.request('POST', '/auth/verify', await this.siwe());
    if (res.status !== 200) throw new Error(JSON.stringify(res.body));
    this.cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    return this;
  }

  /** Sends a transaction and waits for it. */
  async write(address: Address, abi: Abi | readonly unknown[], functionName: string, args: unknown[] = []) {
    const wallet = createWalletClient({ account: this.account, chain: foundry, transport: http(this.env.rpc) });
    const { request } = await this.env.chain.simulateContract({ account: this.account, address, abi: abi as Abi, functionName, args });
    const hash = await wallet.writeContract(request as never);
    const receipt = await this.env.chain.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${functionName} reverted`);
    return hash;
  }

  async upload(name: string, content: string, visibility: string, tradeId?: string) {
    const form = new FormData();
    form.set('visibility', visibility);
    if (tradeId) form.set('tradeId', tradeId);
    form.set('file', new Blob([content]), name);
    return this.call('POST', '/files', form);
  }
}

export class Harness {
  url = '';
  rpc = '';
  app!: NestExpressApplication;
  config!: AppConfig;
  chain!: ReturnType<typeof makeChain>;
  private anvil!: ChildProcess;
  private dbName = `tc_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  private dataDir = mkdtempSync(join(tmpdir(), 'tc-api-'));
  private actors = 0;

  static async start(env: Record<string, string> = {}) {
    const h = new Harness();
    const contracts = resolve(import.meta.dirname, '../../../contracts');
    const port = await freePort();
    h.rpc = `http://127.0.0.1:${port}`;
    h.anvil = spawn('anvil', ['--port', String(port), '--silent', '--accounts', '20'], { stdio: 'ignore' });
    h.chain = makeChain(h.rpc);
    for (let i = 0; ; i++) {
      if (
        await h.chain.getBlockNumber().then(
          () => true,
          () => false,
        )
      )
        break;
      if (i > 100) throw new Error('anvil did not start');
      await new Promise((r) => setTimeout(r, 100));
    }
    const name = `test-${h.dbName}`;
    execFileSync(
      'forge',
      ['script', 'script/Deploy.s.sol', '--rpc-url', h.rpc, '--broadcast', '--private-key', DEPLOYER_KEY, '--offline'],
      { cwd: contracts, env: { ...process.env, DEPLOYMENT_NAME: name, FOUNDRY_BROADCAST: join(h.dataDir, 'broadcast') }, stdio: 'pipe' },
    );

    await h.sql(`CREATE DATABASE "${h.dbName}"`);
    const dbUrl = new URL(ADMIN_DB);
    dbUrl.pathname = h.dbName;
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: resolve(import.meta.dirname, '..'),
      env: { ...process.env, DATABASE_URL: dbUrl.href },
      stdio: 'pipe',
    });
    const file = join(contracts, 'deployments', `${name}.json`);
    h.config = AppConfig.load({
      NODE_ENV: 'test',
      LOG_LEVEL: process.env.TEST_LOG ?? 'silent',
      DATABASE_URL: dbUrl.href,
      RPC_URL: h.rpc,
      DEPLOYMENT_FILE: file,
      WEB_ORIGIN: ORIGIN,
      DATA_DIR: h.dataDir,
      FILE_ENCRYPTION_KEY: 'ab'.repeat(32),
      INDEXER_ENABLED: 'false',
      RATE_LIMIT_PER_MINUTE: '100000',
      ...env,
    });
    rmSync(file);
    h.app = await createApp(h.config);
    await h.app.listen(0, '127.0.0.1');
    h.url = `http://127.0.0.1:${h.app.getHttpServer().address().port}`;
    return h;
  }

  private async sql(statement: string) {
    const client = new pg.Client({ connectionString: ADMIN_DB });
    await client.connect();
    await client.query(statement).finally(() => client.end());
  }
  async stop() {
    await this.app?.close();
    this.anvil?.kill();
    await this.sql(`DROP DATABASE IF EXISTS "${this.dbName}" WITH (FORCE)`);
    rmSync(this.dataDir, { recursive: true, force: true });
  }

  get d() {
    return this.config.deployment;
  }
  get prisma(): PrismaService {
    return this.app.get(PrismaService, { strict: false });
  }
  get indexer(): IndexerService {
    return this.app.get(IndexerService, { strict: false });
  }
  /** Account 0 deployed the protocol and is its admin. */
  actor(index = ++this.actors) {
    return new Actor(this, mnemonicToAccount(MNEMONIC, { addressIndex: index }));
  }
  tick() {
    return this.indexer.tick();
  }
  async grant(role: string, to: Actor) {
    await this.actor(0).write(this.d.roleManager, roleManagerAbi, 'grantRole', [keccak256(toHex(role)), to.account.address]);
  }
  async warp(seconds: number) {
    await this.chain.increaseTime({ seconds });
    await this.chain.mine({ blocks: 1 });
  }
}

function makeChain(rpc: string) {
  return createTestClient({ chain: foundry, mode: 'anvil', transport: http(rpc), pollingInterval: 50 }).extend(publicActions);
}

// -------------------------------------------------------------------- scenario

export async function cast(h: Harness) {
  const [buyer, supplier, verifier, arbitrator, stranger] = [h.actor(), h.actor(), h.actor(), h.actor(), h.actor()];
  await h.grant('VERIFIER_ROLE', verifier);
  await h.grant('ARBITRATOR_ROLE', arbitrator);
  const admin = h.actor(0);
  await h.tick();
  for (const a of [buyer, supplier, verifier, arbitrator, stranger, admin]) await a.signIn();
  await buyer.post('/businesses', { name: 'Nordic Roasters', type: 'BUYER', country: 'SE' });
  await supplier.post('/businesses', { name: 'Sidama Growers Union', type: 'SUPPLIER', country: 'ET', registrationNumber: 'SECRET-1' });
  const product = await supplier.post('/products', {
    name: 'Sidama Grade 1 Washed',
    category: 'COFFEE',
    description: 'Washed arabica',
    productCode: 'COFFEE-ARABICA',
    origin: 'Sidama, Ethiopia',
    originCode: 'ET-SIDAMA',
    unit: 'kg',
    pricePerUnit: usd(6),
    minQuantity: '100',
    available: '50000',
  });
  return { buyer, supplier, verifier, arbitrator, stranger, admin, product };
}
export type Cast = Awaited<ReturnType<typeof cast>>;

export async function offerTerms(h: Harness, c: Cast) {
  // Deadlines follow chain time, which the tests move forward.
  const now = Math.max(Date.now(), Number((await h.chain.getBlock()).timestamp) * 1000);
  return {
    quantity: '10000',
    totalAmount: usd(60_000),
    incoterm: 'FOB',
    deliveryPlace: 'Port of Djibouti',
    inspectionRequirements: 'SCA cupping score of at least 85',
    disputeRules: '',
    challengePeriodHours: 24,
    fundingDeadline: inDays(5, now),
    arbitrator: c.arbitrator.address,
    message: 'Opening offer',
    milestones: [
      { kind: 'PREPARED', title: 'Lot prepared', attestor: c.supplier.address, amount: '0', deadline: inDays(10, now) },
      { kind: 'INSPECTED', title: 'Quality inspection', attestor: c.verifier.address, amount: usd(24_000), deadline: inDays(20, now) },
      { kind: 'RECEIVED', title: 'Goods received', attestor: c.buyer.address, amount: usd(36_000), deadline: inDays(40, now) },
    ],
  };
}

export async function signTrade(h: Harness, actor: Actor, id: string) {
  const s = await actor.get(`/trades/${id}/signing`);
  const signature = await actor.account.signTypedData!(termsTypedData(s.chainId, s.verifyingContract, reviveTerms(s.terms)) as never);
  return actor.post(`/trades/${id}/signatures`, { signature });
}

/** Request, offer, acceptance and both signatures. */
export async function signedTrade(h: Harness, c: Cast) {
  const trade = await c.buyer.post('/trades', { productId: c.product.id, quantity: '10000' });
  await c.supplier.post(`/trades/${trade.id}/offers`, await offerTerms(h, c));
  await c.buyer.post(`/trades/${trade.id}/accept`, { version: 1 });
  await signTrade(h, c.buyer, trade.id);
  await signTrade(h, c.supplier, trade.id);
  return trade.id as string;
}

export async function register(h: Harness, by: Actor, tradeId: string): Promise<Hex> {
  const s = await by.get(`/trades/${tradeId}/signing`);
  await by.write(h.d.tradeAgreement, tradeAgreementAbi, 'createAgreement', [reviveTerms(s.terms), s.buyerSignature, s.supplierSignature]);
  return s.agreementId;
}

export async function fundedTrade(h: Harness, c: Cast) {
  const tradeId = await signedTrade(h, c);
  const id = await register(h, c.buyer, tradeId);
  await c.buyer.write(h.d.settlementToken, mockUSDCAbi, 'faucet', [BigInt(usd(60_000))]);
  await c.buyer.write(h.d.settlementToken, mockUSDCAbi, 'approve', [getAddress(h.d.tradeEscrow), BigInt(usd(60_000))]);
  await c.buyer.write(h.d.tradeEscrow, tradeEscrowAbi, 'fund', [id]);
  await h.tick();
  return { tradeId, id };
}

export const attest = (h: Harness, by: Actor, id: Hex, index: number, evidence: Hex, passed = true) =>
  by.write(h.d.tradeAgreement, tradeAgreementAbi, 'attestMilestone', [id, BigInt(index), passed, evidence]);
