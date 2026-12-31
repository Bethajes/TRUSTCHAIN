# Deployment

| Network | State | Addresses |
| --- | --- | --- |
| Local (31337) | Works. New addresses on every start | `contracts/deployments/` |
| Base Sepolia (84532) | **Not deployed yet.** Needs a funded test key. Rehearsed successfully on a local fork | Will be in `contracts/deployments/84532.json` |
| Base mainnet | Blocked in the deployment script until an independent audit | |

## Contracts on Base Sepolia

1. Get test ETH for a new address from a Base Sepolia faucet. The rehearsal used 15.5 million gas, about 0.0002 ETH at the time. Have at least 0.001.
2. Store its key in an encrypted keystore: `cast wallet import trustchain-deployer --interactive`
3. Copy `contracts/.env.example` to `contracts/.env`. Set `ADMIN_ADDRESS` to a multisig.
4. Deploy:

```bash
cd contracts && source .env
forge script script/Deploy.s.sol --rpc-url base_sepolia --account trustchain-deployer \
  --sender <deployer address> --broadcast --slow --verify    # --verify needs ETHERSCAN_API_KEY
```

5. Commit `deployments/84532.json`.
6. If you set `ADMIN_ADDRESS`, call `acceptDefaultAdminTransfer()` on the RoleManager from that address after two days. Until then the deployer is the administrator.

The workflow *Deploy contracts to Base Sepolia* does the same from GitHub. Create the environment `base-sepolia` with required reviewers, the secrets `DEPLOYER_PRIVATE_KEY` and `BASE_SEPOLIA_RPC_URL`, and optionally `ETHERSCAN_API_KEY`. The result is an artifact that you commit.

## API and web app

On a server with Docker and a domain that points to it:

```bash
cp deploy/.env.example deploy/.env      # fill in every value
docker compose -f deploy/docker-compose.yml up -d --build
```

This starts PostgreSQL, migrations, API, web app and Caddy with automatic HTTPS. Only Caddy is reachable from outside. Then sign in as the administrator and grant the verifier and arbitrator roles under *Administration → Roles*.

This hosted setup has been checked for valid configuration only, because it needs a domain, a Pinata account and the testnet contracts. The images it builds are the ones CI starts.

## Settings

All settings are listed in [`apps/api/.env.example`](../apps/api/.env.example), [`apps/web/.env.example`](../apps/web/.env.example), [`contracts/.env.example`](../contracts/.env.example) and [`deploy/.env.example`](../deploy/.env.example). The API refuses to start with invalid settings.

## Operation

- **Health:** `/api/v1/health/live` for restarts, `/api/v1/health/ready` for database and indexer.
- **Logs:** JSON on standard output, one request id per request.
- **Traces:** set `OTEL_EXPORTER_OTLP_ENDPOINT`.
- **Back up:** PostgreSQL, the `files` volume and `FILE_ENCRYPTION_KEY`. Chain tables can be rebuilt, profiles and negotiations cannot.
- **Watch:** *Administration → Contracts and indexer* shows whether the escrow covers its debts, how far the indexer is and the last error.
- **Update:** `git pull`, then the same `docker compose … up -d --build`. Migrations run first.
- **Contracts cannot be updated.** A new version is a new deployment. The API follows one deployment at a time, so close open trades before you switch.
