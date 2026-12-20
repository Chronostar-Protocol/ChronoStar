---
title: Backend Deployment
description: Deploy and operate the ChronoStar backend API (Node.js 22 + Express) on Render or a standalone server.
---

## Prerequisites

- **Node.js** ≥ 22.0.0 (enforced via `engines` in `backend/package.json`)
- **Deployed contract addresses** — see [`contract/DEPLOY.md`](../../../contract/DEPLOY.md)
- A Stellar Soroban RPC endpoint (testnet or mainnet)

## Environment Variables

Copy `backend/.env.example` to `backend/.env` and fill in the values:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VAULT_CONTRACT_ID` | ✅ | — | ScheduleVault contract address (`C…`) |
| `STREAM_CONTRACT_ID` | ✅ | — | RecurringStream contract address |
| `DCA_CONTRACT_ID` | ✅ | — | DCAPolicy contract address |
| `STELLAR_RPC_URL` | ✅ | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint |
| `STELLAR_NETWORK_PASSPHRASE` | ✅ | `Test SDF Network ; September 2015` | Network passphrase |
| `PORT` | — | `3001` | HTTP listening port |
| `TRUST_PROXY` | — | unset | Set to `1` behind a reverse proxy (Render, etc.) |
| `PUBLIC_BASE_URL` | — | — | Canonical public URL, used in generated links |
| `MAX_SSE_CONNECTIONS` | — | `100` | Maximum concurrent SSE connections |
| `MAX_SSE_PER_IP` | — | `10` | Maximum SSE connections per client IP |

## Deploy on Render

The root [`render.yaml`](../../../../render.yaml) blueprint registers both `chronostar-backend` and `chronostar-keeper` as Render services. To deploy:

1. Fork the repository and connect it to your Render account.
2. Click **New → Blueprint** and select the repository root.
3. Set the secret environment variables (`VAULT_CONTRACT_ID`, `STREAM_CONTRACT_ID`, `DCA_CONTRACT_ID`) in the Render dashboard — they are marked `sync: false` in the blueprint so they are never committed to source.
4. Deploy. The health check path is `/healthz`.

## Run Locally

```bash
cd backend
cp .env.example .env   # fill in contract addresses
npm install
npm run dev            # starts on PORT (default 3001)
```

## Health and Readiness

| Endpoint | Purpose |
| --- | --- |
| `GET /healthz` | Configuration readiness: `200 OK` if valid, otherwise `503` |
| `GET /api/stats` | Aggregated stats across all contracts (requires RPC connectivity) |

The `/healthz` endpoint never calls Soroban or any external service. If startup configuration is invalid, the server exposes diagnostics only and the API returns `503`. An invalid `PORT` falls back to `3001` in diagnostics-only mode. Use it for load-balancer and Render health checks. If the backend starts but `/api/stats` returns errors, verify `STELLAR_RPC_URL` and the contract addresses.

## Persistence

The backend is stateless — all state lives in the Soroban contracts on-chain. No database or persistent volume is required. Contract data is fetched on demand via the Soroban RPC.

## Upgrading

```bash
git pull
cd backend
npm install      # pick up dependency updates
npm run build    # if applicable
npm start
```

On Render, a push to the connected branch triggers an automatic redeploy via the blueprint.

## Related

- [`backend/DEPLOY.md`](../../../../backend/DEPLOY.md) — additional operator notes (this page is the canonical reference; DEPLOY.md links here)
- [Keeper Self-Hosting](/keeper/self-hosting/) — deploy the keeper bot alongside the backend
- [REST API Reference](/api/reference/) — endpoint documentation
