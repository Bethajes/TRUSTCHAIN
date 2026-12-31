# TrustChain

Trade finance, escrow and product verification for exporters and importers who do not know each other yet. The first use case is Ethiopian agricultural exports: coffee, sesame, teff and pulses.

The buyer locks the full price in a smart contract. Payments go to the supplier step by step, each time the person both sides agreed on confirms a milestone. If they disagree, an arbitrator can only split the money between the two of them.

> **Status:** works end to end on a local blockchain. Not deployed to a public network yet. The contracts have **not** had an independent security audit, so do not use them with real funds.

![Demo: the buyer confirms delivery, releases the last payment, rates the supplier and checks a certificate](docs/images/demo.gif)

[Watch the recording as video](docs/images/demo.webm)

| Trade | Dispute |
| --- | --- |
| ![Trade page with milestones and escrow](docs/images/trade.png) | ![Dispute with evidence](docs/images/dispute.png) |
| **Public batch check** | **Dashboard** |
| ![Public provenance record](docs/images/verify.png) | ![Buyer dashboard](docs/images/dashboard.png) |

## Try it

**With Docker** (nothing else needed):

```bash
docker compose up --build
```

**With Node.js 22, pnpm 10 and [Foundry](https://getfoundry.sh) 1.5.1:**

```bash
pnpm install
docker compose up -d postgres        # or set DATABASE_URL to your own PostgreSQL, database name ending in _dev
(cd contracts && forge build)
pnpm build
pnpm dev:stack --seed                # add --prod to serve the production build
```

Open <http://localhost:3000>. The second way prints test keys for a buyer, supplier, verifier, arbitrator and administrator. Import them into a browser wallet and add the network `http://127.0.0.1:8545`, chain id 31337. With Docker, `pnpm demo:seed` adds the same demo data and roles.

### Demo in five minutes

1. As the **buyer**, open *Trades*, then the active trade. Two milestones are confirmed and 40% is paid.
2. Choose *Confirm milestone*, write a statement and confirm in the wallet. Then choose *Release payment*.
3. As the **supplier**, open *Wallet* and withdraw. The amount is the price minus the 0.5% fee.
4. Open *Batches*, then the batch, and scan its QR code or open the public page. Check a file against the recorded certificate.
5. As the **arbitrator**, open *Disputes* and decide the open case.

All demo businesses are fictional and carry "(demo)" in their name.

## How it works

```mermaid
flowchart LR
  A[Request and<br/>negotiate] --> B[Both sign<br/>EIP-712 terms] --> C[Register<br/>on-chain] --> D[Buyer funds<br/>the escrow]
  D --> E[Milestones<br/>confirmed] --> F[Payments<br/>released] --> G[Withdraw<br/>and rate]
  E -. disagreement .-> H[Dispute] --> I[Arbitration,<br/>one appeal] --> G
```

| Part | Technology |
| --- | --- |
| [`contracts/`](contracts) | Solidity 0.8.30, OpenZeppelin 5.6, Foundry |
| [`packages/shared/`](packages/shared) | ABIs, EIP-712 terms and validation used by both apps |
| [`apps/api/`](apps/api) | NestJS, Prisma, PostgreSQL, reorg-safe event indexer, IPFS |
| [`apps/web/`](apps/web) | Next.js, React, Tailwind, wagmi, viem, RainbowKit |

## Tests

| Suite | Tests |
| --- | --- |
| Contracts: unit, attack, fuzz and invariant | 70 |
| API against a real blockchain and database | 30 |
| Browser, full lifecycle and failures | 17 |
| Web components and helpers | 14 |
| Shared terms and hashing | 4 |

CI runs all of them, plus Slither and a start of the Docker stack. Details and limits: [docs/TESTING.md](docs/TESTING.md).

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Smart contracts](docs/SMART_CONTRACTS.md) · [Database](docs/DATABASE_DESIGN.md) · [API](docs/API_DOCUMENTATION.md) · [Security](docs/SECURITY.md) · [Threat model](docs/THREAT_MODEL.md) · [Deployment](docs/DEPLOYMENT.md) · [Testing and performance](docs/TESTING.md) · [Contributing](docs/CONTRIBUTING.md) · [Roadmap and status](docs/ROADMAP.md)

## Licence

[MIT](LICENSE)
