# API

Base path `/api/v1`. The running API serves an interactive reference at `/api/docs` and OpenAPI at `/api/openapi.json` (port 4000).

- **Session:** cookie `tc_session`, HttpOnly, from Sign-In with Ethereum. Requests that change data must come from the web origin.
- **Amounts:** strings in token base units. `"6200000"` is 6.20 tUSD.
- **Lists:** `page` and `pageSize` in, `{items, total, page, pageSize}` out.
- **Errors:** `{statusCode, message, details?, requestId}`. Quote `requestId` when you look for the log line.
- **Limits:** 300 requests per minute and IP address, 60 for sign-in. Files up to 10 MB.
- **Safe retries:** send an `Idempotency-Key` header with a POST request.

## Example

```bash
API=http://localhost:4000/api/v1; ORIGIN=http://localhost:3000

curl "$API/products?category=COFFEE&sort=price_asc&pageSize=1"

# 1. Ask for a nonce   2. sign the EIP-4361 message in a wallet   3. exchange it for a session
curl -X POST "$API/auth/nonce" -H "origin: $ORIGIN"
curl -X POST "$API/auth/verify" -H "origin: $ORIGIN" -H 'content-type: application/json' \
  -c cookies.txt -d '{"message":"localhost:3000 wants you to sign in …","signature":"0x…"}'

curl -X POST "$API/trades" -b cookies.txt -H "origin: $ORIGIN" -H 'content-type: application/json' \
  -H 'idempotency-key: 5c0f…' -d '{"productId":"…","quantity":"1000","message":"For March"}'
```

An offer:

```json
{
  "quantity": "1000", "totalAmount": "6000000000", "incoterm": "FOB", "deliveryPlace": "Port of Djibouti",
  "inspectionRequirements": "Moisture below 12%", "disputeRules": "", "challengePeriodHours": 48,
  "fundingDeadline": "2027-01-10T23:59:00Z", "arbitrator": "0x…", "message": "",
  "milestones": [
    { "kind": "INSPECTED", "title": "Quality inspection", "attestor": "0x…", "amount": "2400000000", "deadline": "2027-02-01T23:59:00Z" },
    { "kind": "RECEIVED", "title": "Goods received", "attestor": "0x…", "amount": "3600000000", "deadline": "2027-03-20T23:59:00Z" }
  ]
}
```

## Routes

Public routes are marked with ○, administrator routes with ●. All others need a session.

| Area | Routes |
| --- | --- |
| Sign-in | ○ `POST /auth/nonce`, ○ `POST /auth/verify`, `POST /auth/logout`, `GET /me`, `PATCH /me` |
| Setup | ○ `GET /config`, ○ `GET /directory`, ○ `GET /health/live`, ○ `GET /health/ready` |
| Businesses | ○ `GET /businesses`, ○ `GET /businesses/{id}`, `POST /businesses`, `PATCH /businesses/me`, `GET` and `POST /businesses/me/verifications` |
| Products | ○ `GET /products`, ○ `GET /products/{id}`, `POST /products`, `PATCH` and `DELETE /products/{id}` |
| Trades | `GET` and `POST /trades`, `GET /trades/{id}`, `POST /trades/{id}/offers`, `…/accept`, `…/close`, `GET /trades/{id}/signing`, `POST /trades/{id}/signatures` |
| Shipments | `PUT /trades/{id}/shipment`, `POST /trades/{id}/shipment/events` |
| Escrow | `GET /escrow/balance`, `GET /escrow/transactions`, `GET /escrow/trades/{id}` (live and indexed state) |
| Blockchain | `GET` and `POST /transactions`, ○ `GET /agreements/{id}/events` |
| Verification | ○ `GET /verification/batches/{id}`, `GET /verification/batches`, `GET /verification/tasks`, `GET /verification/attestations` |
| Files | `POST /files`, ○ `GET /files/{id}` (private files need a session with access), ○ `GET /ipfs/{cid}` |
| Disputes, reputation | `GET /disputes`, ○ `GET /reputation/{address}` |
| Notifications, analytics | `GET /notifications`, `POST /notifications/read`, `GET /analytics/me`, ● `GET /analytics/platform` |
| Administration | ● `GET /admin/users`, `/admin/roles`, `/admin/verifications`, `/admin/audit-logs`, `/admin/system`, ● `POST /admin/verifications/{id}/review`, ● `POST /admin/indexer/rebuild` |

Funding, attesting, releasing, disputing and rating are contract calls from the user's wallet. The API has no route for them on purpose.
