import { defineConfig } from '@playwright/test';

/** Needs `pnpm build` and a PostgreSQL server. Starts its own blockchain, API and web app. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:3000', viewport: { width: 1360, height: 900 }, trace: 'retain-on-failure' },
  webServer: {
    command: 'node ../../scripts/dev-stack.mjs --prod',
    url: 'http://localhost:3000',
    timeout: 90_000,
    reuseExistingServer: !process.env.CI,
    env: { DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgresql://trustchain:trustchain@localhost:5432/trustchain_e2e' },
  },
});
