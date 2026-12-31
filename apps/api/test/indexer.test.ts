import { disputeResolutionAbi, productRegistryAbi, toCode, tradeEscrowAbi } from '@trustchain/shared';
import { keccak256, toHex } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attest, cast, fundedTrade, Harness, usd, type Cast } from './harness.js';

const EVIDENCE = keccak256(toHex('evidence'));
let h: Harness;
let c: Cast;
beforeAll(async () => {
  h = await Harness.start();
  c = await cast(h);
});
afterAll(() => h?.stop());

/** Every chain-derived row, for comparing read models. */
async function snapshot() {
  const p = h.prisma;
  return JSON.parse(
    JSON.stringify([
      await p.escrow.findMany({ orderBy: { agreementId: 'asc' } }),
      await p.escrowTransaction.findMany({ orderBy: { id: 'asc' } }),
      await p.dispute.findMany({ orderBy: { agreementId: 'asc' } }),
      await p.disputeEvidence.findMany({ orderBy: { id: 'asc' } }),
      await p.reputationRecord.findMany({ orderBy: { address: 'asc' } }),
      await p.arbitrator.findMany({ orderBy: { address: 'asc' } }),
      await p.roleGrant.findMany({ orderBy: [{ role: 'asc' }, { address: 'asc' }] }),
      await p.productBatch.findMany({ orderBy: { batchId: 'asc' } }),
      await p.verificationAttestation.findMany({ orderBy: { id: 'asc' } }),
      await p.tradeMilestone.findMany({ orderBy: [{ tradeId: 'asc' }, { index: 'asc' }] }),
      await p.tradeAgreement.findMany({ orderBy: { id: 'asc' }, select: { id: true, status: true } }),
    ]),
  );
}

describe('disputes and refunds', () => {
  it('follows a dispute through appeal to execution', async () => {
    const { tradeId, id } = await fundedTrade(h, c);
    const statement = await c.buyer.upload('statement.txt', 'Moisture above limit', 'PRIVATE', tradeId);
    await c.buyer.write(h.d.disputeResolution, disputeResolutionAbi, 'openDispute', [
      id,
      statement.contentHash,
      `trustchain:file:${statement.id}`,
    ]);
    await h.tick();
    expect((await c.arbitrator.get('/disputes?scope=assigned')).items[0]).toMatchObject({
      status: 'OPEN',
      arbitrator: c.arbitrator.address,
    });
    expect((await c.arbitrator.get(`/trades/${tradeId}`)).escrow.dispute.evidence).toHaveLength(1);
    expect((await c.stranger.get('/disputes?scope=all')).total).toBe(0);

    await c.arbitrator.write(h.d.disputeResolution, disputeResolutionAbi, 'decide', [id, 0, EVIDENCE]);
    await c.supplier.write(h.d.disputeResolution, disputeResolutionAbi, 'appeal', [id]);
    const second = h.actor();
    await h.grant('ARBITRATOR_ROLE', second);
    await c.admin.write(h.d.disputeResolution, disputeResolutionAbi, 'assignArbitrator', [id, second.account.address]);
    await second.write(h.d.disputeResolution, disputeResolutionAbi, 'decide', [id, 5000, EVIDENCE]);
    await c.stranger.write(h.d.disputeResolution, disputeResolutionAbi, 'execute', [id]);
    await h.tick();
    const trade = await c.buyer.get(`/trades/${tradeId}`);
    expect(trade.status).toBe('SETTLED');
    expect(trade.escrow).toMatchObject({
      locked: '0',
      refundedToBuyer: usd(30_000),
      paidToSupplier: usd(30_000),
      dispute: { status: 'EXECUTED', round: 2 },
    });
    // The second arbitrator gained access when assigned, before ever signing in.
    await second.signIn();
    expect((await second.get(`/trades/${tradeId}`)).myRoles).toEqual(['ARBITRATOR']);
  });

  it('marks a dispute withdrawn when the parties settle', async () => {
    const { tradeId, id } = await fundedTrade(h, c);
    await c.supplier.write(h.d.disputeResolution, disputeResolutionAbi, 'openDispute', [id, EVIDENCE, '']);
    await c.buyer.write(h.d.tradeEscrow, tradeEscrowAbi, 'offerSettlement', [id, BigInt(usd(10_000))]);
    await h.tick();
    expect((await c.supplier.get(`/trades/${tradeId}`)).escrow.offerAmount).toBe(usd(10_000));
    await c.supplier.write(h.d.tradeEscrow, tradeEscrowAbi, 'acceptSettlement', [id, BigInt(usd(10_000))]);
    await h.tick();
    expect((await c.supplier.get(`/trades/${tradeId}`)).escrow).toMatchObject({ status: 'SETTLED', dispute: { status: 'WITHDRAWN' } });
  });

  it('refunds after a failed inspection', async () => {
    const { tradeId, id } = await fundedTrade(h, c);
    await attest(h, c.supplier, id, 0, EVIDENCE);
    await attest(h, c.verifier, id, 1, EVIDENCE, false);
    await h.warp(7 * 86_400 + 10);
    await c.buyer.write(h.d.tradeEscrow, tradeEscrowAbi, 'refund', [id]);
    await h.tick();
    const trade = await c.buyer.get(`/trades/${tradeId}`);
    expect(trade).toMatchObject({ status: 'REFUNDED', escrow: { refundedToBuyer: usd(60_000) } });
    expect(trade.milestones[1].status).toBe('FAILED');
  });
});

describe('indexer', () => {
  it('is idempotent and rebuilds to the same state', async () => {
    const before = await snapshot();
    await h.tick();
    expect(await snapshot()).toEqual(before);
    await c.admin.post('/admin/indexer/rebuild');
    expect(await h.prisma.escrow.count()).toBe(0);
    await Promise.all([h.tick(), h.tick(), h.tick()]); // competing workers
    expect(await snapshot()).toEqual(before);
  });

  it('survives NUL bytes and unprintable codes in event strings', async () => {
    await c.stranger.write(h.d.productRegistry, productRegistryAbi, 'registerBatch', [
      'BAD\0REF',
      `0x${'0'.repeat(64)}`,
      `0x${'ff'.repeat(32)}`,
      toCode('ET-X'),
      EVIDENCE,
      'javascript:alert(1)\0',
    ]);
    await h.tick();
    const { items } = await c.stranger.get('/verification/batches');
    expect(items[0]).toMatchObject({ batchRef: 'BADREF', productCode: `0x${'ff'.repeat(32)}` });
  });

  it('rolls back a reorganisation that hits projected events', async () => {
    const before = await snapshot();
    const revert = await h.chain.snapshot();
    const { tradeId, id } = await fundedTrade(h, c);
    expect((await c.buyer.get(`/trades/${tradeId}`)).status).toBe('ACTIVE');

    await h.chain.revert({ id: revert });
    await h.chain.mine({ blocks: 12 }); // a longer branch without the trade
    await h.tick();
    const trade = await c.buyer.get(`/trades/${tradeId}`);
    expect(trade.status).toBe('SIGNED');
    expect(trade.escrow).toBeNull();
    expect(await h.prisma.blockchainEvent.count({ where: { args: { path: ['id'], equals: id } } })).toBe(0);
    const after = await snapshot();
    expect(after.slice(0, 9)).toEqual(before.slice(0, 9));
  });

  it('rolls back when the new chain is shorter', async () => {
    const revert = await h.chain.snapshot();
    const { tradeId } = await fundedTrade(h, c);
    await h.chain.revert({ id: revert });
    await h.tick();
    expect((await c.buyer.get(`/trades/${tradeId}`)).status).toBe('SIGNED');
  });
});

describe('confirmations', () => {
  it('shows events as pending until they are deep enough', async () => {
    const deep = await Harness.start({ CONFIRMATIONS: '3' });
    try {
      const actor = deep.actor(1);
      await deep.grant('VERIFIER_ROLE', actor);
      await deep.tick();
      expect(await deep.prisma.blockchainEvent.count({ where: { projectedAt: null } })).toBeGreaterThan(0);
      expect(await deep.prisma.roleGrant.count({ where: { address: actor.address } })).toBe(0);
      await deep.chain.mine({ blocks: 2 });
      await deep.tick();
      expect(await deep.prisma.roleGrant.count({ where: { address: actor.address } })).toBe(1);
    } finally {
      await deep.stop();
    }
  });
});
