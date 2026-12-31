# Smart contracts

Solidity 0.8.30, EVM version Cancun, OpenZeppelin 5.6.1. No proxies and no upgrades.

```mermaid
flowchart LR
  RM[RoleManager] -.roles, pause.-> TA & TE & DR & PR
  PT[PaymentTokenRegistry] --> TA & TE
  FM[FeeManager] --> TA & TE
  TA[TradeAgreement] <--> TE[TradeEscrow]
  DR[DisputeResolution] --> TE
  TE --> RR[ReputationRegistry]
  PR[ProductRegistry] --> TA
  OA[ThresholdOracleAdapter] --> TA
```

| Contract | Purpose |
| --- | --- |
| `RoleManager` | Roles and the emergency pause |
| `TradeAgreement` | Registers terms signed by both parties and records milestone attestations |
| `TradeEscrow` | Holds the money and computes every payout |
| `DisputeResolution` | Evidence, arbitrators, one appeal, time limits |
| `ReputationRegistry` | Outcomes, distinct partners and ratings from closed escrows |
| `ProductRegistry` | Batches, documents, inspections and custody |
| `PaymentTokenRegistry`, `FeeManager` | Allowed tokens; fee of at most 2% |
| `ThresholdOracleAdapter` | M-of-N reporters acting as one attestor |
| `MockUSDC` | Test token `tUSD` with a public faucet. Never for production |

## Escrow states

```mermaid
stateDiagram-v2
  [*] --> None: createAgreement
  None --> Active: fund
  None --> Cancelled: cancelUnfunded
  Active --> Completed: release (last payment)
  Active --> Refunded: refund
  Active --> Settled: acceptSettlement
  Active --> Disputed: openDispute
  Disputed --> Settled: execute / acceptSettlement
  Disputed --> Refunded: resolveTimeout
```

`refund` and `resolveTimeout` pay the supplier for milestones already passed. If nothing is left for the buyer, the result is Completed.

## Rules worth knowing

- The agreement id is the EIP-712 struct hash of the terms, so the same terms cannot be registered twice. A party can call `revokeTerms` until registration.
- At most 16 milestones, confirmed in order. Amounts must add up to the total. The last one must carry a payment.
- A supplier can never be the attestor of a milestone that pays. Third-party attestors need the verifier role when they attest.
- After a third party confirms, the payment waits for the agreed challenge period (0 to 7 days). The buyer's own confirmation does not wait.
- A failed milestone can still be passed before its deadline. Refunds open 7 days after the first failure or the final deadline, whichever is earlier.
- Tokens that take a fee on transfer are rejected when funding.

## Time limits

| Limit | Value |
| --- | --- |
| Appeal after a first decision | 3 days |
| Arbitrator can be replaced after | 14 days |
| A round without decision can be closed by anyone after | 60 days |
| Refund grace period | 7 days |
| Longest pause, and wait before the next one | 7 days each |
| Longest agreement | 730 days |

## Roles

| Role | Can | Cannot |
| --- | --- | --- |
| Administrator | Grant and revoke roles. Transfer has a 2-day delay on testnet | Move escrowed money or change signed terms |
| Treasurer | Set the fee for new agreements, allow tokens | Change the fee of an existing agreement |
| Dispute manager | Assign an accredited arbitrator when none is active | Decide a dispute |
| Arbitrator | Split an assigned escrow between its two parties | Send money elsewhere |
| Verifier | Attest milestones that name them, inspect batches | Attest for others |
| Pauser | Pause for up to 7 days | Stop withdrawals |

## Gas

Measured by `forge test` in [`contracts/snapshots/GasTest.json`](../contracts/snapshots/GasTest.json). Each call runs as its own transaction, so the values include cold storage and the base cost of 21,000. On Base, a fee for publishing data to Ethereum is added.

| Action | Gas |
| --- | --- |
| Register an agreement with 4 milestones | 501,881 |
| Fund | 138,295 |
| Attest (supplier / verifier) | 92,118 / 98,490 |
| Release 2 milestones | 164,226 |
| Release and close | 309,300 |
| Withdraw | 65,562 |
| Open / decide / execute a dispute | 108,744 / 91,701 / 356,529 |
| Register a batch / add a document | 177,192 / 75,406 |
| Rate | 38,251 |

Closing a trade is the expensive step because it updates the reputation of both parties. Registration grows with the number of milestones.
