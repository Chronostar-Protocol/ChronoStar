# ChronoStar Backend Deployment

> **The canonical deployment reference is now the documentation site:**
> [Operations › Backend Deployment](https://chronostar-protocol.github.io/ChronoStar/operations/backend-deployment/)
>
> This file is kept as a pointer for contributors who navigate directly to the `backend/` directory.

This guide covers deploying the ChronoStar backend API service (Node.js 22 + Express) to Render or standalone servers.

## Prerequisites

- **Node.js**: >=22.0.0 (enforced via `package.json` engines; see `.nvmrc`)
- **Stellar Soroban RPC**: Working testnet or mainnet RPC endpoint
- **Deployed Contract Addresses**: See [`contract/DEPLOY.md`](../contract/DEPLOY.md)

## Environment Variables

Copy `backend/.env.example` to `backend/.env` and configure:

| Variable | Description | Example |
| :--- | :--- | :--- |
| `PORT` | Local or service HTTP listening port | `3001` |
| `STELLAR_RPC_URL` | Stellar Soroban RPC endpoint | `https://soroban-testnet.stellar.org` |
| `NETWORK_PASSPHRASE` | Target Stellar network passphrase | `Test SDF Network ; September 2015` |
| `VAULT_CONTRACT_ID` | ScheduleVault contract ID | `C...` |
| `STREAM_CONTRACT_ID` | RecurringStream contract ID | `C...` |
| `DCA_CONTRACT_ID` | DCAPolicy contract ID | `C...` |
| `COORDINATOR_CONTRACT_ID`| KeeperCoordinator contract ID | `C...` |

## Deployment on Render

The repository provides a [`render.yaml`](../render.yaml) blueprint for automated deployments:
1. Connect repository in Render Dashboard.
2. Select the `chronostar-backend` web service.
3. Configure the environment variables in the Render settings.
4. Deploy the service.

## Health Verification

Verify backend availability:
```bash
curl http://localhost:3001/health
```
Should return HTTP 200 with service status and contract bindings.

## Testnet Reset Recovery

When the Stellar Testnet is reset by SDF, all contract IDs change and existing event streams become invalid. Refer to the [Testnet Reset Recovery Runbook](../docs/src/content/docs/operations/testnet-reset-recovery.md) for instructions on updating contract addresses and resetting the backend event store.

## Local API load budgets

With backend dependencies installed, run `node scripts/ci-load-server.js` from
`backend/` in one terminal and `npm run test:load` in another. The fixture boots
the actual API with an in-memory event store and deterministic RPC responses.
The harness accepts only loopback HTTP targets; it must not be pointed at a
deployment. Set `TEST_PORT` in both terminals to change the port from 3001.

Every scenario must meet the default p50/p95/p99 budgets (50/150/300 ms) and
the maximum error fraction (0.01, or 1%). Override them with
`BUDGET_P50_MS`, `BUDGET_P95_MS`, `BUDGET_P99_MS` and
`BUDGET_MAX_ERROR_RATE`. The script prints the failing scenario and budget and
exits nonzero for any violation. SSE timing measures the time to connect and
receive headers, not the lifetime of the stream.
