# Architecture

```mermaid
flowchart TB
  subgraph Browser
    W[Web app] --- K[Wallet]
  end
  W -->|same origin /api/v1| N[Next.js server] --> A[NestJS API]
  K -->|transactions| C[(Contracts)]
  W -->|reads and simulations| C
  A --> P[(PostgreSQL)]
  A --> F[(IPFS, public files)]
  A --> E[(Encrypted disk, private files)]
  I[Indexer inside the API] -->|events| C
  I --> P
```

## Who is the authority for what

| Data | Authority | Copy |
| --- | --- | --- |
| Balances, escrow state, attestations, disputes, ratings, roles, batches | Contracts | PostgreSQL, written only by the indexer |
| Profiles, listings, negotiation, shipment updates, notifications | PostgreSQL | None |
| Public documents | IPFS, identified by content hash | None |
| Private documents | Encrypted files | Hash on-chain when used as evidence |

The API holds no key and cannot move money. Escrow pages show the live contract state and say when the indexed copy is behind.

## A trade

```mermaid
sequenceDiagram
  actor B as Buyer
  actor S as Supplier
  participant A as API
  participant C as Contracts
  actor V as Verifier
  B->>A: Request product
  S->>A: Offer (terms, milestones, deadlines)
  B->>A: Accept version n
  A->>A: Build terms, hash private document
  B->>A: EIP-712 signature
  S->>A: EIP-712 signature
  B->>C: createAgreement(terms, both signatures)
  B->>C: approve + fund
  C-->>A: events (after confirmations)
  V->>C: attestMilestone(evidence hash)
  Note over C: Challenge period
  B->>C: release (anyone may call)
  S->>C: withdraw
  B->>C: rate
```

## Indexer

1. **Ingest** stores raw events up to the chain head. The hash of the last block is read before and after, so a batch never mixes two branches. The app shows these events as pending.
2. **Project** applies events with enough confirmations to the read model, each in one transaction, exactly once.
3. **Reorganisations** are found by comparing stored block hashes. Orphaned events are dropped. If one was already applied, the read model is rebuilt from the remaining events.

Several API processes may run the indexer at once. A PostgreSQL advisory lock and a cursor check keep the result correct.

## Decisions

| Decision | Reason |
| --- | --- |
| One API process, no microservices or message queue | The load does not need them, and one transaction per event is easier to prove correct |
| Own indexer instead of The Graph | The app needs events and off-chain data in the same queries |
| Contracts cannot be upgraded | Nobody can change the rules of a funded trade. New versions are deployed next to old ones |
| Payments are credited, then withdrawn | A blocked recipient cannot stop the other party from being paid |
| REST with OpenAPI, no GraphQL | One client with known queries |
| API behind the web origin | The session cookie stays first-party and needs no CORS |
| Shipment updates stay off-chain | They inform people. Only milestones move money |

## Extension points

- **Oracles:** any contract with the verifier role can be named as attestor. [`ThresholdOracleAdapter`](../contracts/src/oracle/ThresholdOracleAdapter.sol) shows M-of-N reporting. Replacing an oracle means naming another one in new terms, not changing the escrow.
- **Smart accounts:** signatures are checked with ERC-1271 support, so contract wallets can already trade. Gas sponsorship is possible through `attestMilestoneBySig`, `withdrawFor` and `fundWithPermit`. An ERC-4337 bundler is not integrated.
- **Storage:** local disk, Kubo or Pinata, chosen by configuration.
