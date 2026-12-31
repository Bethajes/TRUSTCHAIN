# Testing and performance

```bash
pnpm contracts:test      # Foundry
pnpm test                # everything except the browser. The API needs PostgreSQL, see TEST_DATABASE_URL
pnpm build && pnpm e2e   # browser. Starts its own blockchain, API and web app
pnpm lint && pnpm format:check && pnpm typecheck
```

`TEST_DATABASE_URL` defaults to `postgresql://trustchain@localhost:5433/trustchain_test`, `E2E_DATABASE_URL` to the database of `docker compose up -d postgres`. Locally, run `playwright install chromium` in `apps/web` once.

## What is covered

| Suite | Covers |
| --- | --- |
| Contracts, 70 | Each function and permission, deadlines, signatures, fees, refunds, appeals, timeouts, reentrancy and hostile tokens. Three fuzz tests with 512 runs. Five invariants with 4,096 calls each: solvency, conservation of money, bounded payouts, final states stay final, reputation matches outcomes |
| API, 30 | Real Anvil, PostgreSQL and signatures. Sign-in abuse, permissions, negotiation, parallel requests, full lifecycle, appeal, settlement, refund, failed transactions, reorganisations, rebuild, two indexers at once |
| Browser, 17 | Registration to rating, public verification with a forged file, dispute, abandoned dispute, settlement, withdrawn signature, rejected request, wrong network, changed account, missing funds, lost connection, access control, 360 px screens |
| Web, 14 | Offer validation, amounts, error messages, upload and retry |
| Shared, 4 | Hashes and signatures equal to the contract |

Contract coverage: 98.96% lines, 97.14% statements, 85.71% branches, 98.80% functions.

Six faults were put into the contracts on purpose, for example a removed reentrancy guard and wrong debt accounting. The tests found all six.

## Not tested

- Base Sepolia, Pinata, WalletConnect sessions and a real MetaMask. The browser tests use a wallet that signs through Anvil, because extensions cannot run in CI.
- Refund after an expired agreement is tested in the contracts and API, not in the browser.
- Trace export to a collector.
- Screen readers. Labels, roles, focus and contrast were considered, but no assistive technology was used.

## Performance

Measured on a small cloud machine with everything on it, using `pnpm dev:stack --seed --prod` and `node scripts/benchmark.mjs`. The database had 100,000 trades, of which the measured user had 5,000. Ten clients at once, 200 requests per route.

| Route | Median | 95% |
| --- | --- | --- |
| Notifications | 18 ms | 23 ms |
| Escrow payments | 26 ms | 37 ms |
| Products | 53 ms | 80 ms |
| Products, text search | 143 ms | 205 ms |
| Own analytics | 111 ms | 150 ms |
| Trades | 165 ms | 246 ms |
| Trades, page 200 | 206 ms | 256 ms |
| Platform analytics (administrator) | 707 ms | 884 ms |

- **Indexer:** 1,000 transactions followed live in 3.8 seconds, including sending them. A rebuild applies about 210 events per second, so 100,000 events would take about 8 minutes.
- **Pages:** largest content painted after 0.1 to 0.3 seconds without network delay. 520 to 570 kB transferred on a first visit, mostly the wallet libraries.
- **Gas:** see [SMART_CONTRACTS.md](SMART_CONTRACTS.md#gas).

What to improve when usage grows, in this order: a trigram index for product search, cached platform analytics, cursors instead of page numbers for long lists, and projecting events in groups during a rebuild.
