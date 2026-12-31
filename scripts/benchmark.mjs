/**
 * Measures the running local stack with a large synthetic history. Start `pnpm dev:stack --seed --prod` first.
 * Writes to the _dev database only. The next start of the stack removes everything again.
 */
import { productRegistryAbi, toCode } from '@trustchain/shared';
import pg from 'pg';
import { createPublicClient, createWalletClient, http, zeroHash } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { createSiweMessage } from 'viem/siwe';

const API = 'http://127.0.0.1:4000/api/v1';
const ORIGIN = 'http://localhost:3000';
const TRADES = 100_000;
const BATCHES = 1_000;
const url = process.env.DATABASE_URL ?? 'postgresql://trustchain:trustchain@localhost:5432/trustchain_dev';
if (!new URL(url).pathname.endsWith('_dev')) throw new Error('Use a database whose name ends in _dev');
const db = new pg.Client({ connectionString: url });
await db.connect();

const account = (addressIndex) => mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex });
async function session(who) {
  const post = (path, body) =>
    fetch(API + path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const { nonce } = await (await post('/auth/nonce', {})).json();
  const message = createSiweMessage({ address: who.address, chainId: 31337, domain: 'localhost:3000', uri: ORIGIN, nonce, version: '1' });
  return (await post('/auth/verify', { message, signature: await who.signMessage({ message }) })).headers.get('set-cookie').split(';')[0];
}
const [buyer, supplier, admin] = [account(1), account(2), account(0)];

console.log(`Adding ${TRADES} trades (5% of them belong to the measured buyer)`);
await db.query(`
  INSERT INTO "User" (id, address, "updatedAt") SELECT gen_random_uuid(), '0xbench' || lpad(i::text, 35, '0'), now() FROM generate_series(1, 5000) i ON CONFLICT DO NOTHING;
  INSERT INTO "Business" (id, "ownerId", name, type, country, "updatedAt") SELECT gen_random_uuid(), id, 'Bench ' || right(address, 6), 'BOTH', 'ET', now() FROM "User" WHERE address LIKE '0xbench%' ON CONFLICT DO NOTHING;
  INSERT INTO "Product" (id, "businessId", name, category, description, "productCode", origin, "originCode", "pricePerUnit", "minQuantity", available, "updatedAt")
    SELECT gen_random_uuid(), b.id, 'Bench coffee ' || n, 'COFFEE', 'x', 'C', 'Sidama', 'ET', 1000000 + n, 1, 1000, now() FROM "Business" b, generate_series(1, 4) n WHERE b.name LIKE 'Bench %';
  CREATE TEMP TABLE bench AS
    SELECT i, gen_random_uuid() id, CASE WHEN i % 20 = 0 THEN '${buyer.address.toLowerCase()}' ELSE '0xbench' || lpad((i % 5000 + 1)::text, 35, '0') END buyer, '0xbench' || lpad(((i * 7) % 5000 + 1)::text, 35, '0') supplier
    FROM generate_series(1, ${TRADES}) i;
  INSERT INTO "TradeAgreement" (id, reference, "productId", "buyerId", "supplierId", status, quantity, unit, "agreementId", "createdAt", "updatedAt")
    SELECT t.id, 'BENCH-' || t.i, (SELECT id FROM "Product" LIMIT 1), bb.id, sb.id, 'COMPLETED', 1, 'kg', '0xb' || lpad(t.i::text, 63, '0'), now() - t.i * interval '1 minute', now() - t.i * interval '1 minute'
    FROM bench t JOIN "User" bu ON bu.address = t.buyer JOIN "Business" bb ON bb."ownerId" = bu.id JOIN "User" su ON su.address = t.supplier JOIN "Business" sb ON sb."ownerId" = su.id;
  INSERT INTO "TradeParty" ("tradeId", address, role) SELECT id, buyer, 'BUYER'::"PartyRole" FROM bench UNION ALL SELECT id, supplier, 'SUPPLIER' FROM bench;
  INSERT INTO "Escrow" ("agreementId", "tradeId", buyer, supplier, token, "totalAmount", "paidToSupplier", status, "createdAt", "fundedAt")
    SELECT '0xb' || lpad(i::text, 63, '0'), id, buyer, supplier, '0x0', 1000000, 1000000, 'COMPLETED'::"EscrowStatus", now(), now() - i * interval '1 minute' FROM bench;
  INSERT INTO "EscrowTransaction" (id, "agreementId", kind, account, token, amount, "txHash", "blockNumber", "occurredAt")
    SELECT 'bench' || i, '0xb' || lpad(i::text, 63, '0'), 'DEPOSIT', buyer, '0x0', 1000000, '0x' || i, i, now() - i * interval '1 minute' FROM bench;
  ANALYZE;`);

const cookies = { buyer: await session(buyer), admin: await session(admin) };
const routes = [
  ['buyer', '/trades'],
  ['buyer', '/trades?page=200'],
  ['buyer', '/escrow/transactions'],
  ['buyer', '/analytics/me'],
  ['buyer', '/products'],
  ['buyer', '/products?search=sidama&sort=price_asc'],
  ['buyer', '/notifications'],
  ['admin', '/admin/users'],
  ['admin', '/analytics/platform'],
];
console.log('\nAPI response time in ms (10 parallel clients, 200 requests per route)');
console.table(
  await routes.reduce(async (acc, [who, path]) => {
    const rows = await acc;
    const times = [];
    let failed = 0;
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        for (let i = 0; i < 20; i++) {
          const start = performance.now();
          const res = await fetch(API + path, { headers: { cookie: cookies[who] } });
          await res.arrayBuffer();
          if (!res.ok) failed++;
          times.push(performance.now() - start);
        }
      }),
    );
    times.sort((a, b) => a - b);
    const at = (p) => Math.round(times[Math.floor(times.length * p)] * 10) / 10;
    return [...rows, { route: path, p50: at(0.5), p95: at(0.95), max: at(0.999), failed }];
  }, Promise.resolve([])),
);

console.log(`Indexer: registering ${BATCHES} batches`);
const config = await (await fetch(`${API}/config`)).json();
const chain = createPublicClient({ chain: foundry, transport: http() });
const wallet = createWalletClient({ account: supplier, chain: foundry, transport: http() });
const done = async () => Number((await db.query(`SELECT count(*) FROM "ProductBatch" WHERE "batchRef" LIKE 'BENCH%'`)).rows[0].count);
const already = await done();
let nonce = await chain.getTransactionCount({ address: supplier.address });
const run = Date.now();
let start = performance.now();
for (let i = 0; i < BATCHES; i += 50)
  await Promise.all(
    Array.from({ length: 50 }, (_, j) =>
      wallet.writeContract({
        address: config.productRegistry,
        abi: productRegistryAbi,
        functionName: 'registerBatch',
        nonce: nonce++,
        gas: 300_000n,
        args: [`BENCH-${run}-${i + j}`, zeroHash, toCode('COFFEE'), toCode('ET'), `0x${'11'.repeat(32)}`, 'ipfs://bench'],
      }),
    ),
  );
while ((await done()) < already + BATCHES) await new Promise((r) => setTimeout(r, 100));
console.log(`  followed the chain live in ${((performance.now() - start) / 1000).toFixed(1)} s (includes sending the transactions)`);
start = performance.now();
const events = Number((await db.query(`SELECT count(*) FROM "BlockchainEvent"`)).rows[0].count);
await fetch(`${API}/admin/indexer/rebuild`, { method: 'POST', headers: { cookie: cookies.admin, origin: ORIGIN } });
const left = async () => Number((await db.query(`SELECT count(*) FROM "BlockchainEvent" WHERE "projectedAt" IS NULL`)).rows[0].count);
do await new Promise((r) => setTimeout(r, 200));
while ((await left()) > 0);
const seconds = (performance.now() - start) / 1000;
console.log(`  rebuilt the read model from ${events} events in ${seconds.toFixed(1)} s, ${Math.round(events / seconds)} events per second`);
await db.end();
