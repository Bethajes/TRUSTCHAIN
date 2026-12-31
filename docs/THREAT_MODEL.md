# Threat model

## What needs protection

Escrowed money, the truth of attestations, private trade documents, sessions, and the availability of payouts.

## Trust

| Actor | Trusted for | Not trusted for |
| --- | --- | --- |
| Buyer, supplier | Their own signature | Anything that benefits them |
| Verifier | Honest attestations on trades that name them | Other trades |
| Arbitrator | A fair split of one escrow | Sending money elsewhere |
| Administrator | Accrediting verifiers and arbitrators | Access to escrowed money |
| API and database | Showing data, negotiation, private files | Balances. The contract decides |
| Token issuer | Not freezing the escrow contract | |

## Threats

| Threat | Protection | What remains |
| --- | --- | --- |
| Supplier confirms its own payment | Contract forbids it | |
| Verifier lies or is bribed | Challenge period, dispute, named attestor, M-of-N adapter | With a period of 0 days there is no time to object |
| Verifier or arbitrator does nothing | Refund after the deadline, replacement after 14 days, close after 60 days | Money can be locked until those limits |
| Buyer never confirms receipt | Supplier can open a dispute before the refund date | Supplier must act in time |
| Colluding arbitrators | Appeal to a different arbitrator, only the two parties can be paid | The second decision is final |
| Stolen administrator key | Cannot move escrows. 2-day delay for a new administrator | Can accredit bad verifiers and arbitrators for new and running disputes. Use a multisig |
| Changed terms before signing | Terms rebuilt from the accepted version. The web app recomputes the id | A replaced web app can show false data. Compare the terms in the wallet |
| Replay on another chain or contract | Domain separator, nonces, id used once | |
| Reentrancy, odd tokens, blocked recipient | Guards, token list, credited payouts | An issuer can freeze the escrow address |
| Chain reorganisation | Confirmations, block hash checks, rebuild | Actions shown as confirmed too early if the setting is too low |
| Session theft, CSRF, forged sign-in | HttpOnly cookie, origin check, single-use nonce | A compromised device |
| Fake reputation | Counts different partners, fees make it costly | Someone with many wallets can still do it. The page says so |
| QR code copied to other goods | None in software. The page says it plainly | Physical checks are needed |
| Wrong document uploaded by a real party | Shows who added it and when | Truth of the content is not proven |
| Trade data on a public chain | Only hashes, addresses, amounts and dates on-chain | Competitors can see amounts and partners of known addresses |

## Accepted limits

- Amounts, milestones and party addresses are public by design.
- Public files on IPFS cannot be withdrawn. Forms warn about this.
- Sign-in proves control of a wallet, not the identity of a person. Business verification is a manual review by an administrator.
