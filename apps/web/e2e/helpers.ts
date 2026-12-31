import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { RPC, accountOf, installWallet, signIn } from './wallet';

export interface User {
  page: Page;
  context: BrowserContext;
}

export async function user(browser: Browser, index: number, options: Parameters<Browser['newContext']>[0] = {}): Promise<User> {
  const context = await browser.newContext(options);
  await installWallet(context, accountOf(index));
  const page = await context.newPage();
  await signIn(page);
  return { page, context };
}

export const rpc = async (method: string, params: unknown[] = []) => {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return (await res.json()).result;
};

/** The confirmation toast appears only after the transaction has its confirmations. */
export const confirmed = (page: Page, label: string) => expect(page.getByText(`${label}: confirmed`).first()).toBeVisible();

export async function createBusiness(page: Page, name: string, type: 'BUYER' | 'SUPPLIER') {
  await page.goto('/onboarding');
  await page.getByLabel('Business name').fill(name);
  await page.getByLabel('What do you do?').selectOption(type);
  await page.getByRole('button', { name: 'Create profile' }).click();
  await expect(page.getByRole('heading', { name: `Welcome, ${name}` })).toBeVisible();
}

export async function createListing(page: Page, name: string) {
  await page.goto('/listings');
  await page.getByRole('button', { name: 'Add listing' }).first().click();
  const form = page.getByRole('dialog');
  const values: [string, string][] = [
    ['Product name', name],
    ['Grade', 'Grade 1'],
    ['Origin code', 'ET-SIDAMA'],
    ['Product code', 'COFFEE-ARABICA'],
    ['Price per kg', '6.00'],
    ['Minimum order', '100'],
    ['Available', '50000'],
    ['Description', 'Washed arabica for the end-to-end test.'],
  ];
  for (const [label, value] of values) await form.getByLabel(label).fill(value);
  await form.getByLabel('Origin', { exact: true }).fill('Sidama, Ethiopia');
  await form.getByRole('button', { name: 'Publish listing' }).click();
  await expect(page.getByRole('link', { name })).toBeVisible();
}

/** Negotiates through both browsers and stops at the requested point. Returns the path of the trade page. */
export async function trade(
  buyer: Page,
  supplier: Page,
  product: string,
  options: { objectDays?: string; until: 'signed' | 'registered' | 'funded' },
) {
  await buyer.goto('/discover');
  await buyer.getByLabel('Search').fill(product);
  await buyer.getByRole('link', { name: product }).click();
  await buyer.getByLabel('Quantity (kg)').fill('1000');
  await expect(buyer.getByText('6,000.00 tUSD')).toBeVisible();
  await buyer.getByRole('button', { name: 'Request trade' }).click();
  await buyer.waitForURL(/\/trades\/[0-9a-f-]+$/);
  const path = new URL(buyer.url()).pathname;

  await supplier.goto(path);
  await supplier.getByRole('button', { name: 'Propose terms' }).click();
  await supplier.getByLabel('Delivery place').fill('Port of Djibouti');
  await supplier.getByLabel('Time to object after each confirmation').selectOption(options.objectDays ?? '0');
  await supplier.getByRole('button', { name: 'Send offer' }).click();
  await expect(supplier.getByText('Waiting for the other party')).toBeVisible();

  await buyer.getByRole('button', { name: 'Accept offer' }).click();
  for (const page of [buyer, supplier]) {
    await page.getByRole('button', { name: 'Sign terms' }).click();
    await expect(page.getByText('Terms signed').first()).toBeVisible();
  }
  if (options.until === 'signed') return path;
  await buyer.getByRole('button', { name: 'Register on-chain' }).click();
  await confirmed(buyer, 'Register agreement');
  if (options.until === 'registered') return path;
  await fund(buyer, path);
  return path;
}

export async function getTestFunds(page: Page) {
  await page.goto('/wallet');
  await page.getByRole('button', { name: /Get 100,000 test/ }).click();
  await confirmed(page, 'Get test funds');
}

export async function fund(buyer: Page, path: string) {
  await buyer.goto(path);
  await buyer.getByRole('button', { name: /^Approve/ }).click();
  await buyer.getByRole('button', { name: 'Fund escrow' }).click();
  await confirmed(buyer, 'Fund escrow');
  await expect(buyer.getByText('Active', { exact: true })).toBeVisible();
}

export async function confirmMilestone(page: Page, path: string, statement: string, button = 'Confirm milestone') {
  await page.goto(path);
  await page.getByRole('button', { name: button }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Statement').fill(statement);
  await dialog.getByRole('button', { name: button === 'Report failure' ? 'Report on-chain' : 'Confirm on-chain' }).click();
  await confirmed(page, button);
}
