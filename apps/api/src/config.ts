import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Deployment } from '@trustchain/shared';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
    DATABASE_URL: z.url(),
    /** Public origin of the web app. Used for the CSRF origin check and the sign-in domain. */
    WEB_ORIGIN: z.url().default('http://localhost:3000'),
    /** Number of reverse proxies in front of the API, so rate limits see the real client IP. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    RPC_URL: z.url().default('http://127.0.0.1:8545'),
    DEPLOYMENT_FILE: z.string(),
    CONFIRMATIONS: z.coerce.number().int().min(1).default(1),
    INDEXER_ENABLED: bool.default(true),
    INDEXER_POLL_MS: z.coerce.number().int().min(100).default(2000),
    INDEXER_BATCH_BLOCKS: z.coerce.number().int().min(1).default(1000),
    STORAGE_DRIVER: z.enum(['local', 'kubo', 'pinata']).default('local'),
    DATA_DIR: z.string().default('.data'),
    IPFS_API_URL: z.url().optional(),
    IPFS_GATEWAY_URL: z.url().optional(),
    PINATA_JWT: z.string().optional(),
    /** 32 bytes, hex. Encrypts private documents at rest. */
    FILE_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
    SESSION_TTL_HOURS: z.coerce.number().positive().default(24),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  })
  .superRefine((c, ctx) => {
    const need = (ok: unknown, message: string) => ok || ctx.addIssue({ code: 'custom', message });
    if (c.STORAGE_DRIVER === 'pinata') need(c.PINATA_JWT && c.IPFS_GATEWAY_URL, 'pinata needs PINATA_JWT and IPFS_GATEWAY_URL');
    if (c.STORAGE_DRIVER === 'kubo') need(c.IPFS_API_URL, 'kubo needs IPFS_API_URL');
    if (c.NODE_ENV === 'production') {
      need(c.WEB_ORIGIN.startsWith('https://') || new URL(c.WEB_ORIGIN).hostname === 'localhost', 'WEB_ORIGIN must use https');
      need(!/^0+$/.test(c.FILE_ENCRYPTION_KEY), 'set a real FILE_ENCRYPTION_KEY');
    }
  });

const deploymentSchema = z.object({
  chainId: z.number(),
  startBlock: z.number(),
  roleManager: address,
  tokenRegistry: address,
  feeManager: address,
  tradeAgreement: address,
  tradeEscrow: address,
  reputationRegistry: address,
  disputeResolution: address,
  productRegistry: address,
  settlementToken: address,
});

export type Env = z.infer<typeof schema>;

export class AppConfig {
  constructor(
    readonly env: Env,
    readonly deployment: Deployment,
  ) {}

  static load(source: NodeJS.ProcessEnv = process.env): AppConfig {
    // An empty line in an env file means "not set".
    const parsed = schema.safeParse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== '')));
    if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
    const file = parsed.data.DEPLOYMENT_FILE;
    if (!existsSync(file)) throw new Error(`DEPLOYMENT_FILE not found: ${file}. Deploy the contracts first.`);
    const deployment = deploymentSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) as Deployment;
    return new AppConfig(parsed.data, deployment);
  }
}
