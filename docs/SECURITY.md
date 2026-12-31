# Security

**No independent audit has been done.** The checks below were made while building the project. They do not replace an audit. The deployment script refuses every network except a local one and Base Sepolia.

## Reporting a problem

Use *Security → Report a vulnerability* in the GitHub repository. Please do not open a public issue. The owner has to enable private reporting in the repository settings first.

## Contracts

- Payout rules depend only on signed terms, attestations and time. No role can redirect escrowed money.
- State changes before token transfers, plus reentrancy guards on functions that move money.
- `SafeERC20`, a list of allowed tokens, and an exact balance check when funding.
- EIP-712 signatures with nonces and deadlines. Contract wallets are supported.
- Total debts per token are tracked. Invariant tests check that the escrow always holds at least that much.
- The pause ends by itself after 7 days and never blocks withdrawals.

### Static analysis

Slither reports no high, 4 medium and 20 low results. An earlier high result (`arbitrary-send-erc20`) was a false positive and disappeared after `_fund` was changed to pass `msg.sender`. The remaining ones were reviewed and accepted. Medium: three local variables that start at zero on purpose, and one return value (the buyer) that is not needed. Low: comparisons with block time, calls to our own contracts in loops over at most 16 milestones, and the token permit call before funding, which is behind the reentrancy guard and limited to allowed tokens. CI fails on any high result.

## API and web app

- Sign-In with Ethereum with single-use nonces, checked domain, URI, chain and expiry. Sessions are random tokens, stored hashed, in HttpOnly cookies.
- Origin check on every request that changes data. Roles come from contract events, not from a column someone can edit.
- Every input is validated by a schema. Queries are parameterised.
- Uploads are checked by content, limited to 10 MB and served as downloads with `nosniff`.
- Private files are encrypted with AES-256-GCM. Trade files can be opened only by the people in that trade, not by administrators. Verification documents can be opened by their owner and administrators.
- Rate limits, security headers, an audit log and logs without secrets.
- Links from contract events are untrusted. The web app only links to content on its own gateway.
- Before signing, the web app recomputes the agreement id and checks the contract address and network.

## Findings during development

| Finding | Severity | Result |
| --- | --- | --- |
| A crafted event string with a NUL character could stop the indexer | High | Fixed: such characters are removed |
| The API compared deadlines with its own clock, not block time | Medium | Fixed |
| Next.js passes on a client's `X-Forwarded-For`, which can evade the rate limit | Medium | The hosted setup puts Caddy in front. Never expose the web app or API directly |
| API closed idle connections before the proxy did, causing random errors | Low | Fixed |
| Known problems in indirect dependencies (`ws`, `effect`, `mysql2`, `es-toolkit`) | High (as published) | Replaced with patched versions |
| Known problems in `zod` 3, `decode-uri-component`, `uuid` and `css-what` inside the wallet connectors | High and moderate (as published) | **Open.** They come with RainbowKit and WalletConnect, which have no compatible update. The code runs only in the browser of the person using it, or at build time |

## Keys

- Never commit keys. `.env` files are ignored by git.
- Deploy with an encrypted Foundry keystore or a protected GitHub environment. Make a multisig the administrator.
- Back up `FILE_ENCRYPTION_KEY`. Without it, private documents cannot be read. There is no key rotation yet.
- The keys in `scripts/` and `docker-compose.yml` are Anvil's published test keys.
