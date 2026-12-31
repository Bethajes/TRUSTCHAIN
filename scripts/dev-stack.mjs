#!/usr/bin/env node
/**
 * Runs the whole platform on this computer: Anvil, contracts, database, API and web app.
 *
 *   pnpm dev:stack            development servers
 *   pnpm dev:stack --seed     adds demo businesses, products and trades
 *   pnpm dev:stack --prod     serves the production build (run `pnpm build` first)
 *
 * Every start is a new local blockchain, so the database is recreated too. Only a database whose name ends in
 * _dev or _e2e is ever dropped. The keys used here are Anvil's published test keys. Never use them elsewhere.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const apiDir = join(root, 'apps/api');
const webDir = join(root, 'apps/web');
const contractsDir = join(root, 'contracts');
const seed = process.argv.includes('--seed');
const prod = process.argv.includes('--prod');

const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const RPC = 'http://127.0.0.1:8545';
const API = 'http://127.0.0.1:4000';
const WEB = 'http://localhost:3000';
const dbUrl = new URL(process.env.DATABASE_URL ?? 'postgresql://trustchain:trustchain@localhost:5432/trustchain_dev');
const dbName = dbUrl.pathname.slice(1);
if (!/^[a-z0-9_]+_(dev|e2e)$/.test(dbName)) {
  console.error(`Refusing to recreate database "${dbName}". Its name must end in _dev or _e2e.`);
  process.exit(1);
}

const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

function run(name, command, args, options) {
  const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'], ...options });
  children.push(child);
  child.on('error', (e) => {
    console.error(`${name}: ${e.message}`);
    stop(1);
  });
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`${name} stopped (${code})`);
      stop(1);
    }
  });
  return child;
}
async function waitFor(name, check, seconds = 90) {
  for (let i = 0; i < seconds * 5; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${name} did not start in ${seconds} seconds`);
}
const ok = (url, init) => fetch(url, init).then((r) => r.ok);
const chainAnswers = () =>
  ok(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}' });

async function resetDatabase() {
  const { Client } = (await import('pg')).default;
  const admin = new URL(dbUrl);
  admin.pathname = '/postgres';
  const client = new Client({ connectionString: admin.href });
  await client.connect().catch(() => {
    throw new Error(`PostgreSQL is not reachable at ${dbUrl.host}. Start it with: docker compose up -d postgres`);
  });
  await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${dbName}"`);
  await client.end();
}

try {
  if (await chainAnswers().catch(() => false)) throw new Error('Port 8545 is already in use. Stop the other local blockchain first.');
  if (!existsSync(join(root, 'packages/shared/dist')) || !existsSync(join(apiDir, 'dist'))) throw new Error('Run `pnpm build` first.');

  run('anvil', 'anvil', ['--silent', '--accounts', '20']);
  await waitFor('anvil', chainAnswers);
  const dataDir = join(root, '.data', dbName);
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });
  execFileSync('forge', ['script', 'script/Deploy.s.sol', '--rpc-url', RPC, '--broadcast', '--private-key', DEPLOYER_KEY, '--offline'], {
    cwd: contractsDir,
    env: { ...process.env, DEPLOYMENT_NAME: dbName },
    stdio: 'pipe',
  });
  await resetDatabase();
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: apiDir, env: { ...process.env, DATABASE_URL: dbUrl.href }, stdio: 'pipe' });

  run('api', 'node', ['dist/main.js'], {
    cwd: apiDir,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
      PORT: '4000',
      DATABASE_URL: dbUrl.href,
      WEB_ORIGIN: WEB,
      RPC_URL: RPC,
      DEPLOYMENT_FILE: join(contractsDir, 'deployments', `${dbName}.json`),
      DATA_DIR: dataDir,
      INDEXER_POLL_MS: '500',
      TRUST_PROXY: '1',
      FILE_ENCRYPTION_KEY: '11'.repeat(32),
      RATE_LIMIT_PER_MINUTE: '5000',
    },
  });
  await waitFor('API', () => ok(`${API}/api/v1/health/ready`));

  const { setUp } = await import('./demo-data.mjs');
  await setUp({ rpc: RPC, api: API, origin: WEB, seed });

  const webEnv = { ...process.env, API_URL: API, PORT: '3000', HOSTNAME: '0.0.0.0', NEXT_TELEMETRY_DISABLED: '1' };
  if (prod) {
    const standalone = join(webDir, '.next/standalone/apps/web');
    if (!existsSync(standalone)) throw new Error('Run `pnpm build` first.');
    cpSync(join(webDir, '.next/static'), join(standalone, '.next/static'), { recursive: true });
    run('web', 'node', ['server.js'], { cwd: standalone, env: { ...webEnv, NODE_ENV: 'production' } });
  } else {
    run('web', 'npx', ['next', 'dev', '-p', '3000'], { cwd: webDir, env: webEnv });
  }
  await waitFor('web app', () => ok(WEB));
  console.log(`
TrustChain is running
  Web app    ${WEB}
  API docs   ${API}/api/docs
  Blockchain ${RPC} (chain id 31337)

Import one of these public Anvil test keys into a browser wallet. Never send real funds to them.
  Administrator  ${DEPLOYER_KEY}
  Buyer          0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
  Supplier       0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a
  Verifier       0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6
  Arbitrator     0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a

Press Ctrl+C to stop.`);
} catch (error) {
  console.error(error.stderr?.toString() || error.message);
  stop(1);
}
