# Database

PostgreSQL 16 with Prisma. Schema: [`schema.prisma`](../apps/api/prisma/schema.prisma), migrations next to it.

```mermaid
erDiagram
  User ||--o| Business : owns
  User ||--o{ Session : has
  User ||--o{ Notification : receives
  User ||--o{ SubmittedTransaction : sent
  Business ||--o{ Product : lists
  Business ||--o{ BusinessVerification : requests
  Product ||--o{ TradeAgreement : "traded in"
  Business ||--o{ TradeAgreement : "buys / supplies"
  TradeAgreement ||--o{ TradeOffer : versions
  TradeAgreement ||--o{ TradeParty : involves
  TradeAgreement ||--o{ TradeMilestone : has
  TradeAgreement ||--o| Shipment : ships
  Shipment ||--o{ ShipmentEvent : logs
  TradeAgreement ||--o| Escrow : "secured by"
  Escrow ||--o{ EscrowTransaction : books
  Escrow ||--o| Dispute : "may have"
  Dispute ||--o{ DisputeEvidence : contains
  ProductBatch ||--o{ ProductDocument : has
  ProductBatch ||--o{ CustodyTransfer : has
  StoredFile }o--o| TradeAgreement : "private to"
```

Not linked by foreign key because their subject may be unknown to the platform: `VerificationAttestation`, `ReputationRecord`, `Rating`, `RoleGrant`, `Arbitrator`, `BlockchainEvent`, `IndexedBlock`, `AuditLog`.

## Rules

- **Chain tables are a cache.** Only the indexer writes `Escrow`, `EscrowTransaction`, `Dispute`, `DisputeEvidence`, `ProductBatch`, `ProductDocument`, `CustodyTransfer`, `VerificationAttestation`, `ReputationRecord`, `Rating`, `RoleGrant` and `Arbitrator`. They can be deleted and rebuilt from `BlockchainEvent`.
- **Money** is `DECIMAL(39,0)` in token base units, wide enough for a `uint128`. No floating point, neither in the database nor in the API.
- **Addresses** are stored in lower case.
- **Sessions** store only a hash of the token.
- **Repeated requests** with the same `Idempotency-Key` return the first response.
- **Status changes** use conditional updates (`WHERE status = …`), so two parallel requests cannot both succeed.

## Personal data

Registration number and contact email are visible to the owner and administrators only. The audit log keeps wallet address and IP address; delete old rows according to the rules that apply to you, because the app does not expire them by itself.
