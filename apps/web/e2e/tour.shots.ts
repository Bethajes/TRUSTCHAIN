import { expect, test } from '@playwright/test';
import { accountOf, installWallet, signIn } from './wallet';

/** Records the README screenshots and the demo video from the seeded local stack: `pnpm --filter @trustchain/web tour`. */
const OUT = '../../docs/images';
const size = { width: 1280, height: 800 };

test('screenshots and page load', async ({ browser }) => {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2 });
  await installWallet(context, accountOf(1));
  const page = await context.newPage();
  const measure = async (path: string) => {
    const cold = await browser.newContext({ viewport: size, storageState: await context.storageState() });
    const p = await cold.newPage();
    await p.goto(path, { waitUntil: 'networkidle' });
    const result = await p.evaluate(
      () =>
        new Promise<{ lcp: number; kb: number }>((done) => {
          new PerformanceObserver((list) => {
            const all = [
              ...performance.getEntriesByType('resource'),
              ...performance.getEntriesByType('navigation'),
            ] as PerformanceResourceTiming[];
            done({
              lcp: Math.round(list.getEntries().at(-1)!.startTime),
              kb: Math.round(all.reduce((s, r) => s + r.transferSize, 0) / 1024),
            });
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        }),
    );
    console.log(`${path}: largest paint ${result.lcp} ms, ${result.kb} kB transferred`);
    await cold.close();
  };
  await signIn(page);
  const { items } = (await (await page.request.get('/api/v1/trades?pageSize=50')).json()) as { items: { id: string; status: string }[] };
  const trade = (status: string) => `/trades/${items.find((t) => t.status === status)!.id}`;
  const batch = (await (await page.request.get('/api/v1/verification/batches?scope=all')).json()).items[0].batchId;
  const shots: [string, string][] = [
    ['/', 'home'],
    ['/discover', 'products'],
    ['/dashboard', 'dashboard'],
    [trade('ACTIVE'), 'trade'],
    [trade('DISPUTED'), 'dispute'],
    [`/verify/${batch}`, 'verify'],
  ];
  for (const [path, name] of shots) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
    await page.screenshot({ path: `${OUT}/${name}.png` });
  }
  for (const path of ['/', '/discover', '/dashboard', trade('ACTIVE')]) await measure(path);
  await context.close();
});

test('demo video', async ({ browser }) => {
  const context = await browser.newContext({ viewport: size, recordVideo: { dir: 'test-results/video', size } });
  await installWallet(context, accountOf(1));
  const page = await context.newPage();
  const pause = (ms = 1800) => page.waitForTimeout(ms);
  await page.goto('/');
  await pause(2500);
  await signIn(page);
  await pause();
  await page.getByRole('link', { name: /^TC-/ }).first().waitFor();
  const { items } = (await (await page.request.get('/api/v1/trades?status=ACTIVE')).json()) as {
    items: { id: string; reference: string }[];
  };
  await page.getByRole('link', { name: items[0]!.reference }).first().click();
  await page.getByRole('button', { name: 'Confirm milestone' }).click();
  await pause(1200);
  await page.getByLabel('Statement').pressSequentially('Received in good condition, weight checked.', { delay: 25 });
  await page.getByRole('button', { name: 'Confirm on-chain' }).click();
  await page.getByRole('button', { name: 'Release payment' }).click();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  await pause(2500);
  await page.getByRole('radio', { name: '5 of 5' }).click();
  await page.getByRole('button', { name: 'Submit rating' }).click();
  await expect(page.getByText('You rated this trade. Thank you.')).toBeVisible();
  await pause();
  const batch = (await (await page.request.get('/api/v1/verification/batches?scope=all')).json()).items[0].batchId;
  await page.goto(`/verify/${batch}`);
  await pause();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'origin-certificate.txt', mimeType: 'text/plain', buffer: Buffer.from('Demo certificate of origin') });
  await pause(3000);
  await context.close();
  await page.video()!.saveAs(`${OUT}/demo.webm`);
});
