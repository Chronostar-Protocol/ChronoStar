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
| `EVENT_STORE_DRIVER` | Event-store driver identifier. See [Event-store configuration](#event-store-configuration). | `file` |
| `EVENT_STORE_PATH` | Filesystem path used by the `file` driver | `data/events.json` |

## Event-store configuration

The backend caches upcoming contract events through `createEventStore()` in [`src/store.js`](src/store.js). [`src/config.js`](src/config.js) validates contract IDs, `STELLAR_RPC_URL`, `PORT`, `STELLAR_NETWORK_PASSPHRASE`, `MAX_SSE_CONNECTIONS`, and `MAX_SSE_PER_IP`. Those startup checks do not include `EVENT_STORE_DRIVER` or `EVENT_STORE_PATH`. If `getConfigProblems()` reports any problem, the process logs the list and exits.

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

`src/config.js` rejects invalid contract addresses, non-HTTP(S) RPC URLs, ports outside 1–65535, an empty network passphrase, and non-positive SSE limits. Invalid values there stop startup.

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
