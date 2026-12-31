# Status and roadmap

## Definition of done

| Requirement | State |
| --- | --- |
| Complete application for buyers, suppliers, verifiers, arbitrators and administrators | Done |
| Secure, tested contracts | Done, without independent audit |
| Escrow, partial payments, refunds, disputes with appeal | Done |
| Negotiation and EIP-712 agreements | Done |
| Batches, QR codes, IPFS, public verification | Done. Tested with a real Kubo node. Pinata is not tested against its service |
| Shipment tracking and milestone verification | Done |
| Reputation | Done |
| Indexer with reorganisation handling | Done |
| Backend, database, migrations, OpenAPI | Done |
| Unit, integration, fuzz, invariant and browser tests | Done |
| Docker, CI, health checks, logs, traces | Done. Trace export is not tested |
| Documentation, screenshots, demo video | Done |
| WalletConnect | Built. **Needs a project id** from the owner |
| Base Sepolia deployment | **Blocked:** needs a funded test key. Rehearsed on a local fork |
| Public web address | **Blocked:** needs a server, a domain and a Pinata account |
| Independent security audit | **Not done.** Required before real money |
| Licence | **Open:** the package files say MIT, but there is no licence file. The owner decides |

## Next

1. Deploy to Base Sepolia and run trades with test users.
2. Usability tests with exporters and importers, and translations into Amharic and Afaan Oromo.
3. Independent audit and a bug bounty.
4. Legal review: escrow, arbitration, foreign currency rules and data protection in the countries involved.

## Later

- Several verifiers for one milestone in the interface (the contract adapter exists)
- Sponsored gas and smart accounts (ERC-4337)
- Email notifications and rotation of the file encryption key
- Oracle connections to laboratories, customs and carriers
- Improvements listed under [performance](TESTING.md#performance)
