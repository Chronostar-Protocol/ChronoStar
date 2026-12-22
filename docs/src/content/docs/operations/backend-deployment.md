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
| `EVENT_STORE_DRIVER` | — | `file` | Event-store driver. See [Event-store configuration](#event-store-configuration). |
| `EVENT_STORE_PATH` | — | `data/events.json` | Filesystem path used by the `file` driver |

## Event-store configuration

The backend caches upcoming contract events through `createEventStore()` in `backend/src/store.js`. `backend/src/config.js` validates contract IDs, `STELLAR_RPC_URL`, `PORT`, `STELLAR_NETWORK_PASSPHRASE`, `MAX_SSE_CONNECTIONS`, and `MAX_SSE_PER_IP`. Those startup checks do not include `EVENT_STORE_DRIVER` or `EVENT_STORE_PATH`. If configuration problems are found, the process logs them and exits.

Accepted `EVENT_STORE_DRIVER` values are matched case-insensitively. Omit the variable to use the default driver, `file`.

### `file` (default)

- **Configuration value:** `file`, or leave `EVENT_STORE_DRIVER` unset
- **Persistence:** Events are stored as JSON at `EVENT_STORE_PATH` (default `data/events.json`, resolved from the process working directory). A completed append writes a temporary file, calls `fsync`, then renames it into place, so the cache survives process restart when that path is on durable storage. A missing file is treated as an empty store. Invalid records in an existing file are discarded on load. JSON that cannot be parsed causes load to fail.
- **Concurrency:** Appends inside one process are serialized on a write queue. Cross-process access uses a lock file at `<EVENT_STORE_PATH>.lock`. A lock older than 30 seconds is treated as stale. Run one backend instance per store file. Multiple instances that share the same path contend on the lock and can fail appends.
- **Failure behavior:** Failures while creating the directory, taking the lock, writing, or renaming are logged, stored as the last write error, and rethrown to the caller. A failed write does not permanently block later appends. `GET /api/events` appends after reading chain state, so a store write failure fails that request.
- **Production suitability:** Suitable only when `EVENT_STORE_PATH` is on a persistent volume, the process user can write that path, and a single backend instance owns the file. An ephemeral filesystem loses the cache on restart or redeploy.

### `memory` and `inmemory`

- **Configuration value:** `memory` or `inmemory`
- **Persistence:** None. Events stay in process memory and are lost on restart.
- **Concurrency:** Safe only inside one process. Separate backend instances do not share this cache.
- **Failure behavior:** Load, append, and list operate in memory and do not perform disk I/O.
- **Production suitability:** Use for local development and tests. This driver is not suitable for production.

### `postgres`, `pg`, and `sqlite`

- **Configuration value:** `postgres`, `pg`, or `sqlite`
- **Persistence:** These drivers are stubs. Each one currently delegates `load`, `append`, and `list` to an in-memory store. No database connection is opened, and no schema is created, so data does not survive restart.
- **Concurrency:** Same as the in-memory fallback: one process only.
- **Failure behavior:** Initialization does not fail when a database is missing, because no database is contacted. Runtime behavior matches the in-memory driver.
- **Production suitability:** Not suitable for production. These identifiers do not provide durable Postgres or SQLite storage.

### Invalid configuration

`backend/src/config.js` rejects invalid contract addresses, non-HTTP(S) RPC URLs, ports outside 1–65535, an empty network passphrase, and non-positive SSE limits. Invalid values there stop startup.

`EVENT_STORE_DRIVER` is not part of that validation. `createEventStore()` lowercases the value and selects a matching driver. An unrecognized value currently selects the `file` driver rather than aborting startup. Set an explicit supported identifier in every environment.

### Local development

```bash
# Default file-backed cache in the backend working directory
EVENT_STORE_DRIVER=file
EVENT_STORE_PATH=data/events.json

# Optional in-memory cache for throwaway local runs
# EVENT_STORE_DRIVER=memory
```

### Production

```bash
EVENT_STORE_DRIVER=file
EVENT_STORE_PATH=/var/chronostar/events.json
```

Mount a persistent volume for the directory that contains `EVENT_STORE_PATH`, run a single backend instance against that file, and confirm the process user can create the directory, lock file, and JSON file. Use `file` when event history must survive restarts.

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

Authoritative protocol state lives in the Soroban contracts and is fetched on demand via the Soroban RPC. The backend also keeps an event cache whose durability depends on `EVENT_STORE_DRIVER`. See [Event-store configuration](#event-store-configuration). The default `file` driver needs a writable persistent volume if the cache must survive restarts.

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
