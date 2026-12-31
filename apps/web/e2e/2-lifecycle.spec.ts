import { expect, test, type Page } from '@playwright/test';
import { signIn } from './wallet';
import { confirmed, confirmMilestone, createBusiness, createListing, getTestFunds, rpc, trade, user, type User } from './helpers';

/**
 * The complete trade described in the specification, through the interface, with real signatures and transactions.
 * Runs last: its dispute tests move the time of the blockchain forward, and that cannot be undone.
 */
test.describe.configure({ mode: 'serial' });
let buyer: Page, supplier: Page, verifier: Page, arbitrator: Page, admin: Page;
const all: User[] = [];
let path = '';
let batchUrl = '';

test.beforeAll(async ({ browser }) => {
  for (const index of [1, 2, 3, 4, 0]) all.push(await user(browser, index));
  [buyer, supplier, verifier, arbitrator, admin] = all.map((u) => u.page) as [Page, Page, Page, Page, Page];
});
test.afterAll(async () => {
  for (const u of all) await u.context.close();
});

test('businesses register, and an administrator verifies one', async () => {
  await createBusiness(buyer, 'Nordic Roasters', 'BUYER');
  await createBusiness(supplier, 'Sidama Growers', 'SUPPLIER');
  await supplier.goto('/settings');
  await supplier
    .getByLabel('Document')
    .setInputFiles({ name: 'licence.txt', mimeType: 'text/plain', buffer: Buffer.from('trade licence') });
  await supplier.getByRole('button', { name: 'Request verification' }).click();
  await expect(supplier.getByText('Your document is being reviewed.')).toBeVisible();

  await admin.goto('/admin');
  await admin.getByRole('tab', { name: 'Verifications' }).click();
  await admin.getByRole('button', { name: 'Approve' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(admin.getByText('No requests to review')).toBeVisible();
  await supplier.reload();
  await expect(supplier.getByText('Your business is verified.')).toBeVisible();
});

test('the parties negotiate, sign, register and fund a trade', async () => {
  await createListing(supplier, 'Lifecycle Coffee');
  await getTestFunds(buyer);
  path = await trade(buyer, supplier, 'Lifecycle Coffee', { until: 'funded' });
  await expect(buyer.getByText('Live from the contract')).toBeVisible();
});

test('the supplier registers a batch with a certificate', async () => {
  await supplier.goto(path);
  await supplier.getByRole('link', { name: 'Register a batch' }).click();
  const dialog = supplier.getByRole('dialog');
  await expect(dialog.getByText(/For trade TC-/)).toBeVisible();
  await dialog.getByLabel('Batch reference').fill('E2E-LOT-1');
  await dialog.getByRole('button', { name: 'Register on-chain' }).click();
  await confirmed(supplier, 'Register batch');
  await supplier.getByRole('link', { name: 'E2E-LOT-1' }).click();
  await expect(supplier.getByAltText('QR code for batch E2E-LOT-1')).toBeVisible();
  await supplier.getByRole('button', { name: 'Add document' }).click();
  await supplier
    .getByRole('dialog')
    .getByLabel('Document')
    .setInputFiles({ name: 'origin.txt', mimeType: 'text/plain', buffer: Buffer.from('certificate of origin') });
  await supplier.getByRole('button', { name: 'Publish document' }).click();
  await confirmed(supplier, 'Add document');
  batchUrl = supplier.url().replace('/batches/', '/verify/');
});

test('the shipment is tracked and milestones release payments', async () => {
  await confirmMilestone(supplier, path, 'Packed and sealed');
  await supplier.getByRole('button', { name: 'Add shipment' }).click();
  await supplier.getByLabel('Carrier').fill('Ethio Freight');
  await supplier.getByLabel('Tracking reference').fill('EF-1');
  await supplier.getByLabel('To', { exact: true }).fill('Port of Djibouti');
  await supplier.getByRole('button', { name: 'Save shipment' }).click();
  await supplier.getByRole('button', { name: 'Report update' }).click();
  await supplier.getByRole('dialog').getByLabel('Location').fill('Modjo dry port');
  await supplier.getByRole('dialog').getByRole('button', { name: 'Report update' }).click();
  await expect(supplier.getByText('In transit, Modjo dry port')).toBeVisible();

  await verifier.goto('/inspections');
  await expect(verifier.getByText('Ready for you')).toBeVisible();
  await verifier.getByRole('link', { name: /^TC-/ }).first().click();
  await verifier.waitForURL(/\/trades\//);
  await confirmMilestone(verifier, path, 'Moisture 11%, score 86');

  await supplier.goto(path);
  await supplier.getByRole('button', { name: 'Release payment' }).click();
  await confirmed(supplier, 'Release payment');
  await expect(supplier.getByText('2,400.00 tUSD paid')).toBeVisible();

  await confirmMilestone(buyer, path, 'Received in good condition');
  await buyer.getByRole('button', { name: 'Release payment' }).click();
  await expect(buyer.getByText('Completed', { exact: true })).toBeVisible();
});

test('the supplier withdraws the net amount and both sides rate', async () => {
  await supplier.goto('/wallet');
  await expect(supplier.getByText('5,970.00 tUSD').first()).toBeVisible();
  await supplier.getByRole('button', { name: 'Withdraw' }).click();
  await confirmed(supplier, 'Withdraw');
  await expect(supplier.getByText('0.00 tUSD', { exact: true })).toBeVisible();
  for (const page of [buyer, supplier]) {
    await page.goto(path);
    await page.getByRole('radio', { name: '5 of 5' }).click();
    await page.getByRole('button', { name: 'Submit rating' }).click();
    await expect(page.getByText('You rated this trade. Thank you.')).toBeVisible();
  }
});

test('anyone can check the batch, and a changed file is recognised', async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto(batchUrl);
  await expect(page.getByText('Matches the blockchain')).toBeVisible();
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'origin.txt', mimeType: 'text/plain', buffer: Buffer.from('certificate of origin') });
  await expect(page.getByText(/is identical to the certificate of origin/)).toBeVisible();
  await input.setInputFiles({ name: 'forged.txt', mimeType: 'text/plain', buffer: Buffer.from('certificate of origin!') });
  await expect(page.getByText(/matches no document of this batch/)).toBeVisible();
  await expect(page.getByText('Genuine product')).toBeVisible();
  await page.close();
});

test('a dispute freezes the escrow and an arbitrator splits it', async () => {
  const disputed = await trade(buyer, supplier, 'Lifecycle Coffee', { until: 'funded' });
  await buyer.getByRole('button', { name: 'Open a dispute' }).click();
  await buyer.getByRole('dialog').getByLabel('Statement').fill('Moisture above the limit');
  await buyer.getByRole('dialog').getByRole('button', { name: 'Open dispute' }).click();
  await confirmed(buyer, 'Open dispute');
  await expect(buyer.getByText('Disputed', { exact: true })).toBeVisible();

  await supplier.goto(disputed);
  await supplier.getByRole('button', { name: 'Add evidence' }).click();
  await supplier.getByRole('dialog').getByLabel('Statement').fill('Lab report attached');
  await supplier.getByRole('button', { name: 'Submit evidence' }).click();
  await confirmed(supplier, 'Submit evidence');

  await arbitrator.goto('/disputes');
  await arbitrator.getByRole('link', { name: /^TC-/ }).click();
  await expect(arbitrator.getByRole('link', { name: 'add-evidence.txt' }).first()).toBeVisible();
  await arbitrator.getByRole('button', { name: 'Decide' }).click();
  await arbitrator.getByLabel('Share for the supplier (%)').fill('30');
  await arbitrator.getByRole('dialog').getByLabel('Statement').fill('Partial quality claim');
  await arbitrator.getByRole('button', { name: 'Submit decision' }).click();
  await confirmed(arbitrator, 'Decide dispute');

  // Pass the three-day appeal window, on the chain and in the browser.
  await expect(buyer.getByText(/Either party can appeal until/)).toBeVisible();
  await rpc('evm_increaseTime', [3 * 86_400 + 60]);
  await rpc('evm_mine');
  await buyer.clock.setSystemTime(Date.now() + (3 * 86_400 + 120) * 1000);
  await buyer.reload();
  // The sign-in lasted 24 hours, so the buyer signs in again.
  if (
    await buyer
      .getByRole('heading', { name: 'Sign in with your wallet' })
      .isVisible()
      .catch(() => false)
  )
    await buyer.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await buyer.getByRole('button', { name: 'Carry out decision' }).click();
  await expect(buyer.getByText('Settled', { exact: true })).toBeVisible();
  await expect(buyer.getByText('4,200.00 tUSD').first()).toBeVisible();
});

test('a dispute without any decision can be closed after 60 days', async () => {
  const abandoned = await trade(buyer, supplier, 'Lifecycle Coffee', { until: 'funded' });
  await buyer.getByRole('button', { name: 'Open a dispute' }).click();
  await buyer.getByRole('dialog').getByLabel('Statement').fill('No answer');
  await buyer.getByRole('dialog').getByRole('button', { name: 'Open dispute' }).click();
  await confirmed(buyer, 'Open dispute');
  await expect(buyer.getByRole('button', { name: 'Close without a decision' })).toHaveCount(0);
  await rpc('evm_increaseTime', [61 * 86_400]);
  await rpc('evm_mine');
  await buyer.clock.setSystemTime(Date.now() + 65 * 86_400_000);
  await signIn(buyer, `/login?next=${abandoned}`, true);
  await buyer.getByRole('button', { name: 'Close without a decision' }).click();
  await expect(buyer.getByText('Refunded', { exact: true })).toBeVisible();
});
