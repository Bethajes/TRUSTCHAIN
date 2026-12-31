import { productRegistryAbi, reputationRegistryAbi, toCode, tradeAgreementAbi, tradeEscrowAbi } from '@trustchain/shared';
import { keccak256, toHex, type Hex } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attest, cast, fundedTrade, Harness, offerTerms, signedTrade, signTrade, usd, type Cast } from './harness.js';

let h: Harness;
let c: Cast;
beforeAll(async () => {
  h = await Harness.start();
  c = await cast(h);
});
afterAll(() => h?.stop());

describe('authentication', () => {
  it('rejects a reused nonce, a foreign domain, a foreign chain and a forged signature', async () => {
    const actor = h.actor(15);
    const good = await actor.siwe();
    expect((await actor.request('POST', '/auth/verify', good)).status).toBe(200);
    expect((await actor.request('POST', '/auth/verify', good)).status).toBe(401);
    for (const bad of [{ domain: 'evil.example' }, { chainId: 1 }, { uri: 'https://evil.example' }, { expirationTime: new Date(1) }])
      expect((await actor.request('POST', '/auth/verify', await actor.siwe(bad))).status).toBe(401);
    const { message } = await actor.siwe();
    const forged = await h.actor(16).account.signMessage!({ message });
    expect((await actor.request('POST', '/auth/verify', { message, signature: forged })).status).toBe(401);
  });

  it('protects private routes, checks Origin and ends sessions on sign-out', async () => {
    const actor = h.actor(17);
    expect((await actor.request('GET', '/me')).status).toBe(401);
    await actor.signIn();
    expect((await actor.request('GET', '/me')).status).toBe(200);
    expect((await actor.request('PATCH', '/me', { displayName: 'x' }, { origin: 'https://evil.example' })).status).toBe(403);
    await actor.post('/auth/logout');
    expect((await actor.request('GET', '/me')).status).toBe(401);
  });

  it('limits admin routes to the on-chain admin', async () => {
    expect((await c.buyer.request('GET', '/admin/users')).status).toBe(403);
    expect((await c.admin.request('GET', '/admin/users')).status).toBe(200);
    expect((await c.admin.get('/me')).roles).toContain('DEFAULT_ADMIN_ROLE');
  });
});

describe('businesses and products', () => {
  it('hides private business fields', async () => {
    const { items } = await c.stranger.get('/businesses?search=sidama');
    expect(items).toHaveLength(1);
    const text = JSON.stringify([items, await c.stranger.get(`/businesses/${items[0].id}`)]);
    expect(text).not.toContain('SECRET-1');
    expect((await c.supplier.get('/me')).business.registrationNumber).toBe('SECRET-1');
  });

  it('runs business verification with a private document', async () => {
    const file = await c.supplier.upload('licence.txt', 'trade licence', 'PRIVATE');
    expect(file.cid).toBeNull();
    await c.supplier.post('/businesses/me/verifications', { fileId: file.id });
    expect((await c.supplier.request('POST', '/businesses/me/verifications', { fileId: file.id })).status).toBe(409);
    expect((await c.stranger.request('GET', `/files/${file.id}`)).status).toBe(403);
    const { items } = await c.admin.get('/admin/verifications');
    expect((await c.buyer.request('POST', `/admin/verifications/${items[0].id}/review`, { approve: true })).status).toBe(403);
    await c.admin.post(`/admin/verifications/${items[0].id}/review`, { approve: true });
    expect((await c.admin.request('POST', `/admin/verifications/${items[0].id}/review`, { approve: false })).status).toBe(409);
    expect((await c.stranger.get('/products?verified=true')).total).toBe(1);
  });

  it('validates input and ownership', async () => {
    const bad = await c.supplier.request('POST', '/products', { name: '', pricePerUnit: '-1' });
    expect(bad.status).toBe(400);
    expect(bad.body.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['name', 'pricePerUnit', 'category']));
    expect((await c.buyer.request('PATCH', `/products/${c.product.id}`, { name: 'Mine' })).status).toBe(403);
    const before = await c.supplier.get(`/products/${c.product.id}`);
    await c.supplier.call('PATCH', `/products/${c.product.id}`, { grade: 'Grade 1' });
    expect(await c.supplier.get(`/products/${c.product.id}`)).toMatchObject({ unit: before.unit, grade: 'Grade 1' });
    expect((await c.buyer.request('GET', '/products/not-a-uuid')).status).toBe(400);
  });

  it('checks file content, not only the name', async () => {
    const form = new FormData();
    form.set('visibility', 'PUBLIC');
    form.set('file', new Blob(['<script>']), 'x.pdf');
    expect((await c.supplier.request('POST', '/files', form)).status).toBe(400);
    const html = new FormData();
    html.set('visibility', 'PUBLIC');
    html.set('file', new Blob(['<script>']), 'x.html');
    expect((await c.supplier.request('POST', '/files', html)).status).toBe(400);
  });
});

describe('negotiation', () => {
  it('replays a repeated request with the same idempotency key', async () => {
    const body = { productId: c.product.id, quantity: '500' };
    const first = await c.buyer.request('POST', '/trades', body, { 'idempotency-key': 'k1' });
    const second = await c.buyer.request('POST', '/trades', body, { 'idempotency-key': 'k1' });
    expect(second.body.id).toBe(first.body.id);
    expect(second.headers.get('idempotent-replay')).toBe('true');
    const other = await c.buyer.request('POST', '/trades', { ...body, quantity: '600' }, { 'idempotency-key': 'k1' });
    expect(other.status).toBe(422);
  });

  it('enforces order limits', async () => {
    const order = (quantity: string) => c.buyer.request('POST', '/trades', { productId: c.product.id, quantity });
    expect((await order('10')).body.message).toMatch(/minimum/);
    expect((await order('9999999')).body.message).toMatch(/available/);
    expect((await c.stranger.request('POST', '/trades', { productId: c.product.id, quantity: '500' })).status).toBe(403);
  });

  it('counters, versions and protects offers', async () => {
    const trade = await c.buyer.post('/trades', { productId: c.product.id, quantity: '10000' });
    const terms = await offerTerms(h, c);
    expect((await c.stranger.request('GET', `/trades/${trade.id}`)).status).toBe(404);
    expect((await c.stranger.request('POST', `/trades/${trade.id}/offers`, terms)).status).toBe(404);
    await c.supplier.post(`/trades/${trade.id}/offers`, terms);
    expect((await c.supplier.request('POST', `/trades/${trade.id}/accept`, { version: 1 })).status).toBe(403);
    await c.buyer.post(`/trades/${trade.id}/offers`, terms);
    expect((await c.supplier.request('POST', `/trades/${trade.id}/accept`, { version: 1 })).status).toBe(409);
    await c.supplier.post(`/trades/${trade.id}/accept`, { version: 2 });
    expect((await c.supplier.request('POST', `/trades/${trade.id}/offers`, terms)).status).toBe(409);
    expect((await c.buyer.request('POST', `/trades/${trade.id}/close`)).status).toBe(409);
    // Bob's signature on Alice's behalf
    const s = await c.stranger.account.signMessage!({ message: 'x' });
    expect((await c.buyer.request('POST', `/trades/${trade.id}/signatures`, { signature: s })).status).toBe(400);
    expect((await signTrade(h, c.buyer, trade.id)).complete).toBe(false);
    expect((await signTrade(h, c.supplier, trade.id)).complete).toBe(true);
  });

  it('refuses terms the contract would reject', async () => {
    const trade = await c.buyer.post('/trades', { productId: c.product.id, quantity: '10000' });
    const t = await offerTerms(h, c);
    const send = (x: object) => c.supplier.request('POST', `/trades/${trade.id}/offers`, { ...t, ...x });
    expect((await send({ totalAmount: usd(1) })).body.message).toMatch(/add up/);
    expect((await send({ arbitrator: c.stranger.address })).body.message).toMatch(/accredited arbitrator/);
    const rogue = t.milestones.map((m, i) => (i === 1 ? { ...m, attestor: c.stranger.address } : m));
    expect((await send({ milestones: rogue })).body.message).toMatch(/not an accredited verifier/);
    const self = t.milestones.map((m, i) => (i === 1 ? { ...m, attestor: c.supplier.address } : m));
    expect((await send({ milestones: self })).body.message).toMatch(/supplier cannot confirm/);
  });

  it('reopens the negotiation when a party withdraws its signature, but not for a stranger', async () => {
    const id = await signedTrade(h, c);
    const { agreementId } = await c.buyer.get(`/trades/${id}`);
    await c.stranger.write(h.d.tradeAgreement, tradeAgreementAbi, 'revokeTerms', [agreementId]);
    await h.tick();
    expect((await c.buyer.get(`/trades/${id}`)).status).toBe('SIGNED');
    await c.supplier.write(h.d.tradeAgreement, tradeAgreementAbi, 'revokeTerms', [agreementId]);
    await h.tick();
    const reopened = await c.buyer.get(`/trades/${id}`);
    expect(reopened).toMatchObject({ status: 'NEGOTIATING', agreementId: null });
    expect(reopened.parties.every((p: any) => p.signedAt === null)).toBe(true);
    await c.supplier.post(`/trades/${id}/offers`, await offerTerms(h, c));
  });

  it('completes two parallel signatures exactly once', async () => {
    const trade = await c.buyer.post('/trades', { productId: c.product.id, quantity: '10000' });
    await c.supplier.post(`/trades/${trade.id}/offers`, await offerTerms(h, c));
    await c.buyer.post(`/trades/${trade.id}/accept`, { version: 1 });
    const results = await Promise.all([signTrade(h, c.buyer, trade.id), signTrade(h, c.supplier, trade.id)]);
    expect(results.filter((r) => r.complete)).toHaveLength(1);
    expect((await c.buyer.get(`/trades/${trade.id}`)).status).toBe('SIGNED');
  });
});

describe('complete trade', () => {
  it('goes from funding to reputation', async () => {
    const { tradeId, id } = await fundedTrade(h, c);
    let trade = await c.buyer.get(`/trades/${tradeId}`);
    expect(trade.status).toBe('ACTIVE');
    expect(trade.escrow.locked).toBe(usd(60_000));
    expect(await c.buyer.get(`/escrow/trades/${tradeId}`)).toMatchObject({ inSync: true, live: { status: 'ACTIVE' } });

    // Supplier registers a batch with a public document.
    const doc = await c.supplier.upload('origin.txt', 'Certificate of origin', 'PUBLIC');
    const meta = await c.supplier.upload('batch.json', '{"altitude":"1900 m"}', 'PUBLIC');
    expect((await fetch(`${h.url}/api/v1/ipfs/${doc.cid}`)).headers.get('content-disposition')).toMatch(/attachment/);
    await c.supplier.write(h.d.productRegistry, productRegistryAbi, 'registerBatch', [
      'SID-001',
      id,
      toCode('COFFEE-ARABICA'),
      toCode('ET-SIDAMA'),
      meta.contentHash,
      `ipfs://${meta.cid}`,
    ]);
    await h.tick();
    const batchId = (await c.supplier.get('/verification/batches')).items[0].batchId as Hex;
    await c.supplier.write(h.d.productRegistry, productRegistryAbi, 'addDocument', [
      batchId,
      doc.contentHash,
      toCode('ORIGIN_CERT'),
      `ipfs://${doc.cid}`,
    ]);

    // Shipment events are off-chain and limited to the parties.
    await c.supplier.call('PUT', `/trades/${tradeId}/shipment`, {
      carrier: 'ESL',
      trackingRef: 'ESL-1',
      origin: 'Hawassa',
      destination: 'Gothenburg',
    });
    const event = { status: 'IN_TRANSIT', location: 'Modjo dry port', occurredAt: new Date().toISOString() };
    expect((await c.buyer.request('POST', `/trades/${tradeId}/shipment/events`, event)).status).toBe(403);
    await c.supplier.post(`/trades/${tradeId}/shipment/events`, event);

    // Verifier sees the task only as ready once the previous step is done.
    const task = async () => (await c.verifier.get('/verification/tasks')).find((t: any) => t.trade.id === tradeId);
    expect((await task()).ready).toBe(false);
    await attest(h, c.supplier, id, 0, keccak256(toHex('prepared')));
    await h.tick();
    expect((await task()).ready).toBe(true);
    const report = await c.verifier.upload('report.txt', 'Score 87', 'PRIVATE', tradeId);
    expect((await fetch(`${h.url}/api/v1/files/${report.id}`, { headers: { cookie: c.buyer.cookie } })).status).toBe(200);
    expect((await c.stranger.request('GET', `/files/${report.id}`)).status).toBe(403);
    await attest(h, c.verifier, id, 1, report.contentHash);
    await c.verifier.write(h.d.productRegistry, productRegistryAbi, 'attestInspection', [
      batchId,
      true,
      doc.contentHash,
      `ipfs://${doc.cid}`,
    ]);
    await h.warp(86_400);
    await c.stranger.write(h.d.tradeEscrow, tradeEscrowAbi, 'release', [id]);
    await h.tick();
    trade = await c.buyer.get(`/trades/${tradeId}`);
    expect(trade.escrow).toMatchObject({ locked: usd(36_000), paidToSupplier: usd(24_000), fees: usd(120) });
    expect(trade.milestones[1]).toMatchObject({ status: 'PASSED', evidenceHash: report.contentHash });

    await attest(h, c.buyer, id, 2, keccak256(toHex('received')));
    await c.supplier.write(h.d.tradeEscrow, tradeEscrowAbi, 'release', [id]);
    await h.tick();
    expect((await c.supplier.get(`/trades/${tradeId}`)).status).toBe('COMPLETED');
    expect((await c.supplier.get('/escrow/balance')).claimable).toBe(usd(59_700));
    await c.supplier.write(h.d.tradeEscrow, tradeEscrowAbi, 'withdraw', [h.d.settlementToken, c.supplier.account.address]);
    await c.buyer.write(h.d.reputationRegistry, reputationRegistryAbi, 'rate', [id, 5, keccak256(toHex('great'))]);
    await h.tick();
    expect((await c.supplier.get('/escrow/balance')).claimable).toBe('0');
    expect(await c.stranger.get(`/reputation/${c.supplier.address}`)).toMatchObject({
      completed: 1,
      averageRating: 5,
      uniqueCounterparties: 1,
      volume: usd(60_000),
      completionRate: 100,
    });
    const kinds = (await c.supplier.get('/escrow/transactions')).items.map((t: any) => t.kind);
    expect(kinds).toEqual(['WITHDRAWAL', 'RELEASE', 'RELEASE']);

    const batch = await c.stranger.get(`/verification/batches/${batchId}`);
    expect(batch).toMatchObject({ matchesChain: true, originCode: 'ET-SIDAMA', documents: [{ docHash: doc.contentHash }] });
    expect(batch.inspections).toHaveLength(1);
    expect(batch.names[c.supplier.address]).toMatchObject({ status: 'VERIFIED' });
    expect((await c.buyer.get('/notifications')).unread).toBeGreaterThan(3);
    expect(await c.admin.get('/admin/system')).toMatchObject({ escrow: { solvent: true } });
    expect((await c.admin.get('/analytics/platform')).escrow.paid).toBe(usd(60_000));
    expect((await c.buyer.get('/analytics/me')).buyer.paid).toBe(usd(60_000));
    expect((await c.admin.get('/admin/audit-logs')).items.length).toBeGreaterThan(10);
  });

  it('records failed transactions', async () => {
    const { TransactionTracker } = await import('../dist/chain/blockchain.controller.js');
    const { createWalletClient, http } = await import('viem');
    const { foundry } = await import('viem/chains');
    const wallet = createWalletClient({ account: c.buyer.account, chain: foundry, transport: http(h.rpc) });
    const hash = await wallet.writeContract({
      address: h.d.tradeEscrow,
      abi: tradeEscrowAbi,
      functionName: 'release',
      args: [keccak256('0x01')],
      gas: 200_000n,
    });
    await h.chain.waitForTransactionReceipt({ hash });
    await c.buyer.post('/transactions', { hash, action: 'release' });
    await h.app.get(TransactionTracker, { strict: false }).reconcile();
    expect((await c.buyer.get('/transactions')).items[0]).toMatchObject({ hash, status: 'FAILED' });
    expect((await c.stranger.get('/transactions')).total).toBe(0);
  });

  it('serves health and OpenAPI', async () => {
    expect((await fetch(`${h.url}/api/v1/health/ready`)).status).toBe(200);
    const spec = (await (await fetch(`${h.url}/api/openapi.json`)).json()) as any;
    expect(spec.paths['/api/v1/trades/{id}/offers'].post.requestBody.content['application/json'].schema.properties.milestones).toBeTruthy();
  });
});
