import { expect, test, type Page } from '@playwright/test';
import { createBusiness, createListing, confirmed, getTestFunds, trade, user, type User } from './helpers';
import { accountOf, installWallet } from './wallet';

/** What people see when something goes wrong. Uses its own accounts, so it does not depend on the other file. */
test.describe.configure({ mode: 'serial' });
let buyer: Page, supplier: Page;
const all: User[] = [];
let path = '';

test.beforeAll(async ({ browser }) => {
  for (const index of [11, 12]) all.push(await user(browser, index));
  [buyer, supplier] = all.map((u) => u.page) as [Page, Page];
  await createBusiness(buyer, 'Careful Imports', 'BUYER');
  await createBusiness(supplier, 'Guji Exporters', 'SUPPLIER');
  await createListing(supplier, 'Problem Coffee');
  path = await trade(buyer, supplier, 'Problem Coffee', { until: 'registered' });
});
test.afterAll(async () => {
  for (const u of all) await u.context.close();
});

const wallet = (page: Page, change: string) => page.evaluate(`window.testWallet.${change}`);

test('a buyer without funds is told so', async () => {
  await buyer.goto(path);
  await expect(buyer.getByText('You need 6,000.00 tUSD. Your wallet holds 0.00 tUSD.')).toBeVisible();
  await getTestFunds(buyer);
});

test('a rejected request changes nothing and can be repeated', async () => {
  await buyer.goto(path);
  const approve = buyer.getByRole('button', { name: /^Approve/ });
  await approve.waitFor();
  await wallet(buyer, 'reject = true');
  await approve.click();
  await expect(buyer.getByText('You declined the request in your wallet.')).toBeVisible();
  await expect(approve).toBeEnabled();
  await wallet(buyer, 'reject = false');
  await approve.click();
  await confirmed(buyer, 'Approve deposit');
});

test('a wallet on another network is switched before sending', async () => {
  await buyer.getByRole('button', { name: 'Fund escrow' }).waitFor();
  await wallet(buyer, "setChain('0x14a34')");
  await buyer.getByRole('button', { name: 'Fund escrow' }).click();
  await confirmed(buyer, 'Fund escrow');
  expect(await wallet(buyer, 'chainId')).toBe('0x7a69');
});

test('a wallet that changes account is warned and cannot send', async () => {
  await buyer.goto(path);
  await buyer.getByRole('button', { name: 'Offer a settlement' }).waitFor();
  await wallet(buyer, `setAccount('${accountOf(13)}')`);
  await expect(buyer.getByRole('alert').getByText(/but you are signed in as/)).toBeVisible();
  await buyer.getByRole('button', { name: 'Offer a settlement' }).click();
  await buyer.getByLabel(/Amount for the supplier/).fill('1000');
  await buyer.getByRole('button', { name: 'Send offer' }).click();
  await expect(buyer.getByText(/Your wallet is on a different account/)).toBeVisible();
  await buyer.reload();
});

test('the parties end a trade by agreement and the buyer gets the rest back', async () => {
  await buyer.getByRole('button', { name: 'Offer a settlement' }).click();
  await buyer.getByLabel(/Amount for the supplier/).fill('7000');
  await expect(buyer.getByText('This is more than the escrow holds.')).toBeVisible();
  await buyer.getByLabel(/Amount for the supplier/).fill('1000');
  await buyer.getByRole('button', { name: 'Send offer' }).click();
  await confirmed(buyer, 'Offer settlement');
  await supplier.goto(path);
  await supplier.getByRole('button', { name: 'Accept settlement' }).click();
  await expect(supplier.getByText('Settled', { exact: true })).toBeVisible();
  await buyer.goto('/wallet');
  await expect(buyer.getByText('5,000.00 tUSD').first()).toBeVisible();
});

test('a signature can be withdrawn before registration', async () => {
  await trade(buyer, supplier, 'Problem Coffee', { until: 'signed' });
  await buyer.getByRole('button', { name: 'Withdraw my signature' }).click();
  await confirmed(buyer, 'Withdraw signature');
  await expect(buyer.getByText('Negotiating', { exact: true })).toBeVisible();
});

test('a lost connection is explained and recovers', async () => {
  await buyer.route('**/api/v1/analytics/me', (route) => route.abort());
  await buyer.goto('/analytics');
  await expect(buyer.getByText('You appear to be offline. Check your connection and try again.')).toBeVisible();
  await buyer.unroute('**/api/v1/analytics/me');
  await buyer.getByRole('button', { name: 'Try again' }).click();
  await expect(buyer.getByText('Trades by status')).toBeVisible();
});

test('strangers cannot open a trade, and signed-out visitors are asked to sign in', async ({ browser }) => {
  const stranger = await user(browser, 14);
  await stranger.page.goto(path);
  await expect(stranger.page.getByText('This could not be loaded')).toBeVisible();
  await stranger.page.goto('/admin');
  await expect(stranger.page.getByText('This page is for administrators')).toBeVisible();
  await stranger.context.close();
  const visitor = await browser.newPage();
  await visitor.goto(path);
  await expect(visitor.getByRole('heading', { name: 'Sign in with your wallet' })).toBeVisible();
  await visitor.close();
});

test('pages fit a phone without sideways scrolling, and the menu works', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, storageState: await all[0]!.context.storageState() });
  await installWallet(context, accountOf(11));
  const page = await context.newPage();
  for (const url of [
    '/',
    '/discover',
    '/verify',
    '/dashboard',
    '/trades',
    path,
    '/wallet',
    '/analytics',
    '/settings',
    '/batches',
    '/notifications',
  ]) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const [content, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(content, `${url} is wider than the screen`).toBeLessThanOrEqual(width!);
  }
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Trades' }).click();
  await expect(page.getByRole('heading', { name: 'Trades', exact: true })).toBeVisible();
  await context.close();
});
