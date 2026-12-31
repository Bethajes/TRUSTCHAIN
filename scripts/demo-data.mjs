/**
 * Sets up the local stack: roles for the verifier and the arbitrator, and with `seed`, demo content.
 * Demo businesses are fictional and carry "(demo)" in their name.
 */
import {
  mockUSDCAbi,
  productRegistryAbi,
  roleManagerAbi,
  termsTypedData,
  toCode,
  tradeAgreementAbi,
  tradeEscrowAbi,
  disputeResolutionAbi,
} from '@trustchain/shared';
import { createPublicClient, createWalletClient, http, keccak256, toHex } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { createSiweMessage } from 'viem/siwe';

const MNEMONIC = 'test test test test test test test test test test test junk';
const DAY = 86_400_000;
const usd = (n) => (BigInt(Math.round(n * 100)) * 10_000n).toString();
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();

export async function setUp({ rpc, api, origin, seed }) {
  const chain = createPublicClient({ chain: foundry, transport: http(rpc), pollingInterval: 100 });
  const config = await fetch(`${api}/api/v1/config`).then((r) => r.json());

  async function actor(addressIndex) {
    const account = mnemonicToAccount(MNEMONIC, { addressIndex });
    const wallet = createWalletClient({ account, chain: foundry, transport: http(rpc) });
    let cookie = '';
    const call = async (method, path, body) => {
      const isForm = body instanceof FormData;
      const res = await fetch(`${api}/api/v1${path}`, {
        method,
        headers: { cookie, origin, ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
        body: isForm ? body : body && JSON.stringify(body),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
      if (path === '/auth/verify') cookie = res.headers.get('set-cookie').split(';')[0];
      return text ? JSON.parse(text) : null;
    };
    const { nonce } = await call('POST', '/auth/nonce', {});
    const message = createSiweMessage({
      address: account.address,
      chainId: config.chainId,
      domain: new URL(origin).host,
      uri: origin,
      nonce,
      version: '1',
    });
    await call('POST', '/auth/verify', { message, signature: await account.signMessage({ message }) });
    return {
      account,
      get: (path) => call('GET', path),
      post: (path, body = {}) => call('POST', path, body),
      put: (path, body) => call('PUT', path, body),
      patch: (path, body) => call('PATCH', path, body),
      upload: (name, content, visibility, tradeId) => {
        const form = new FormData();
        form.set('visibility', visibility);
        if (tradeId) form.set('tradeId', tradeId);
        form.set('file', new Blob([content]), name);
        return call('POST', '/files', form);
      },
      write: async (address, abi, functionName, args) => {
        const { request } = await chain.simulateContract({ account, address, abi, functionName, args });
        const receipt = await chain.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
        if (receipt.status !== 'success') throw new Error(`${functionName} reverted`);
      },
    };
  }

  const admin = await actor(0);
  const [buyer, supplier, verifier, arbitrator] = await Promise.all([1, 2, 3, 4].map(actor));
  for (const [role, who] of [
    ['VERIFIER_ROLE', verifier],
    ['ARBITRATOR_ROLE', arbitrator],
  ])
    await admin.write(config.roleManager, roleManagerAbi, 'grantRole', [keccak256(toHex(role)), who.account.address]);
  // Offers may only name accredited verifiers, so wait until the indexer has seen the roles.
  for (let i = 0; ; i++) {
    const { verifiers, arbitrators } = await buyer.get('/directory');
    if (verifiers.length && arbitrators.length) break;
    if (i > 100) throw new Error('The indexer did not pick up the roles');
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!seed) return;

  await verifier.post('/businesses', {
    name: 'Highland Quality Lab (demo)',
    type: 'SERVICE',
    country: 'ET',
    city: 'Addis Ababa',
    description: 'Coffee and grain inspection.',
  });
  await arbitrator.post('/businesses', {
    name: 'Horn Trade Arbitration (demo)',
    type: 'SERVICE',
    country: 'KE',
    city: 'Nairobi',
    description: 'Arbitration for commodity trade.',
  });
  await buyer.post('/businesses', {
    name: 'Fjord Roasters (demo)',
    type: 'BUYER',
    country: 'NO',
    city: 'Bergen',
    description: 'Small-batch coffee roaster and importer.',
  });
  await supplier.post('/businesses', {
    name: 'Bensa Growers Union (demo)',
    type: 'SUPPLIER',
    country: 'ET',
    city: 'Hawassa',
    description: 'Union of washing stations in the Sidama highlands. We export washed and natural lots.',
    registrationNumber: 'DEMO-0001',
  });
  const other = await actor(5);
  await other.post('/businesses', {
    name: 'Humera Oilseeds (demo)',
    type: 'SUPPLIER',
    country: 'ET',
    city: 'Humera',
    description: 'Sesame and pulses from the north-west lowlands.',
  });
  const licence = await supplier.upload('trade-licence-demo.txt', 'Demo trade licence', 'PRIVATE');
  const request = await supplier.post('/businesses/me/verifications', { fileId: licence.id });
  await admin.post(`/admin/verifications/${request.id}/review`, { approve: true, note: 'Demo review' });

  const list = (who, name, category, productCode, origin, originCode, price, grade, description) =>
    who.post('/products', {
      name,
      category,
      productCode,
      origin,
      originCode,
      grade,
      description,
      unit: 'kg',
      pricePerUnit: usd(price),
      minQuantity: '500',
      available: '60000',
    });
  const washed = await list(
    supplier,
    'Sidama Grade 1 Washed',
    'COFFEE',
    'COFFEE-ARABICA',
    'Bensa, Sidama',
    'ET-SIDAMA',
    6.2,
    'Grade 1',
    'Fully washed arabica, dried on raised beds. Current crop.',
  );
  const natural = await list(
    supplier,
    'Guji Natural Grade 1',
    'COFFEE',
    'COFFEE-ARABICA',
    'Hambela, Guji',
    'ET-GUJI',
    6.9,
    'Grade 1',
    'Sun-dried natural arabica, hand sorted.',
  );
  const sesame = await list(
    other,
    'Humera Whitish Sesame',
    'SESAME',
    'SESAME-WHITE',
    'Humera, Tigray',
    'ET-HUMERA',
    1.85,
    '99% purity',
    'Machine cleaned sesame seed in 50 kg bags.',
  );
  await list(
    other,
    'Red Kidney Beans',
    'PULSES',
    'BEANS-RED-KIDNEY',
    'Metekel, Benishangul-Gumuz',
    'ET-METEKEL',
    1.1,
    undefined,
    'Sorted red kidney beans, new crop.',
  );
  await list(supplier, 'White Teff', 'TEFF', 'TEFF-WHITE', 'Ada, Oromia', 'ET-ADA', 1.6, undefined, 'Cleaned white teff grain.');

  const until = async (id, status) => {
    for (let i = 0; i < 150; i++) {
      const trade = await buyer.get(`/trades/${id}`);
      if (trade.status === status) return trade;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Trade did not reach ${status}`);
  };
  async function fund(product, seller, quantity, price, note) {
    const trade = await buyer.post('/trades', { productId: product.id, quantity: String(quantity), message: note });
    const total = quantity * price;
    await seller.post(`/trades/${trade.id}/offers`, {
      quantity: String(quantity),
      totalAmount: usd(total),
      incoterm: 'FOB',
      deliveryPlace: 'Port of Djibouti',
      inspectionRequirements: 'Moisture below 12%. Sample approved by the named lab.',
      disputeRules: 'Lab results decide quality claims.',
      challengePeriodHours: 0,
      fundingDeadline: inDays(5),
      arbitrator: arbitrator.account.address,
      message: 'Price includes grading and bagging.',
      milestones: [
        { kind: 'PREPARED', title: 'Product prepared and packaged', attestor: seller.account.address, amount: '0', deadline: inDays(14) },
        {
          kind: 'INSPECTED',
          title: 'Quality inspection passed',
          attestor: verifier.account.address,
          amount: usd(total * 0.4),
          deadline: inDays(21),
        },
        { kind: 'RECEIVED', title: 'Goods received', attestor: buyer.account.address, amount: usd(total * 0.6), deadline: inDays(60) },
      ],
    });
    await buyer.post(`/trades/${trade.id}/accept`, { version: 1 });
    let signing;
    for (const party of [buyer, seller]) {
      signing = await party.get(`/trades/${trade.id}/signing`);
      const terms = revive(signing.terms);
      await party.post(`/trades/${trade.id}/signatures`, {
        signature: await party.account.signTypedData(termsTypedData(signing.chainId, signing.verifyingContract, terms)),
      });
    }
    signing = await buyer.get(`/trades/${trade.id}/signing`);
    await buyer.write(config.tradeAgreement, tradeAgreementAbi, 'createAgreement', [
      revive(signing.terms),
      signing.buyerSignature,
      signing.supplierSignature,
    ]);
    await buyer.write(config.token.address, mockUSDCAbi, 'approve', [config.tradeEscrow, BigInt(usd(total))]);
    await buyer.write(config.tradeEscrow, tradeEscrowAbi, 'fund', [signing.agreementId]);
    await until(trade.id, 'ACTIVE');
    return { id: trade.id, agreement: signing.agreementId };
  }
  const confirm = async (who, trade, index, text) => {
    const file = await who.upload(`milestone-${index + 1}.txt`, text, 'PRIVATE', trade.id);
    await who.write(config.tradeAgreement, tradeAgreementAbi, 'attestMilestone', [trade.agreement, BigInt(index), true, file.contentHash]);
  };
  const release = (trade) => supplier.write(config.tradeEscrow, tradeEscrowAbi, 'release', [trade.agreement]);

  await buyer.write(config.token.address, mockUSDCAbi, 'faucet', [500_000n * 1_000_000n]);

  const done = await fund(natural, supplier, 2000, 6.9, 'Trial order.');
  await confirm(supplier, done, 0, 'Demo packing list');
  await confirm(verifier, done, 1, 'Demo inspection report');
  await confirm(buyer, done, 2, 'Demo delivery note');
  await release(done);

  const active = await fund(washed, supplier, 10_000, 6.2, 'We would like 10 tonnes for January.');
  await supplier.put(`/trades/${active.id}/shipment`, {
    carrier: 'Demo Freight',
    trackingRef: 'DEMO-7781',
    origin: 'Hawassa',
    destination: 'Port of Djibouti',
  });
  await supplier.post(`/trades/${active.id}/shipment/events`, {
    status: 'IN_TRANSIT',
    location: 'Modjo dry port',
    note: 'Container sealed',
    occurredAt: new Date().toISOString(),
  });
  const metadata = await supplier.upload('batch.json', JSON.stringify({ schema: 'trustchain-batch-v1', note: 'Demo batch' }), 'PUBLIC');
  await supplier.write(config.productRegistry, productRegistryAbi, 'registerBatch', [
    'SID-W-001',
    active.agreement,
    toCode('COFFEE-ARABICA'),
    toCode('ET-SIDAMA'),
    metadata.contentHash,
    `ipfs://${metadata.cid}`,
  ]);
  await confirm(supplier, active, 0, 'Demo packing list 2');
  await confirm(verifier, active, 1, 'Demo inspection report 2');
  await release(active);
  const batchId = await chain.readContract({
    address: config.productRegistry,
    abi: productRegistryAbi,
    functionName: 'computeBatchId',
    args: [supplier.account.address, 'SID-W-001'],
  });
  const certificate = await supplier.upload('origin-certificate.txt', 'Demo certificate of origin', 'PUBLIC');
  await supplier.write(config.productRegistry, productRegistryAbi, 'addDocument', [
    batchId,
    certificate.contentHash,
    toCode('ORIGIN_CERT'),
    `ipfs://${certificate.cid}`,
  ]);
  const report = await verifier.upload('batch-report.txt', 'Demo batch inspection', 'PUBLIC');
  await verifier.write(config.productRegistry, productRegistryAbi, 'attestInspection', [
    batchId,
    true,
    report.contentHash,
    `ipfs://${report.cid}`,
  ]);

  const disputed = await fund(washed, supplier, 1000, 6.2, 'Second lot.');
  const claim = await buyer.upload('claim.txt', 'Demo claim: moisture above the agreed limit.', 'PRIVATE', disputed.id);
  await buyer.write(config.disputeResolution, disputeResolutionAbi, 'openDispute', [
    disputed.agreement,
    claim.contentHash,
    `trustchain:file:${claim.id}`,
  ]);

  const open = await buyer.post('/trades', { productId: sesame.id, quantity: '20000', message: 'Can you ship before March?' });
  await until(open.id, 'REQUESTED');
  await until(disputed.id, 'DISPUTED');
  await until(done.id, 'COMPLETED');
}

const revive = (t) => ({
  ...t,
  totalAmount: BigInt(t.totalAmount),
  fundingDeadline: BigInt(t.fundingDeadline),
  signatureDeadline: BigInt(t.signatureDeadline),
  milestones: t.milestones.map((m) => ({ ...m, amount: BigInt(m.amount), deadline: BigInt(m.deadline) })),
});

if (import.meta.filename === process.argv[1]) {
  await setUp({ rpc: 'http://127.0.0.1:8545', api: 'http://127.0.0.1:4000', origin: 'http://localhost:3000', seed: true });
  console.log('Demo data added.');
}
