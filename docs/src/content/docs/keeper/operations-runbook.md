---
title: Keeper Operations Runbook
description: Production operations runbook for running ChronoStar keeper nodes.
---

## Overview

ChronoStar keepers monitor on-chain schedules across `ScheduleVault`, `RecurringStream`, and `DCAPolicy` contracts, executing pending actions (`release`, `tick`, `execute_swap`) as soon as target ledgers are reached.

## Environment Setup

Create `.env` inside the `keeper/` directory:

```env
NODE_ENV=production
STELLAR_NETWORK_PASSPHRASE="Public Global Stellar Network ; September 2015"
SOROBAN_RPC_URL="https://soroban-rpc.mainnet.stellar.org"
KEEPER_SECRET_KEY="S..."
POLL_INTERVAL_MS=15000
MAX_FEE_STROOPS=100000
# Optional: pause new submissions during a bounded UTC maintenance period.
MAINTENANCE_WINDOW_UTC="2026-01-01T00:00:00Z/2026-01-01T01:00:00Z"
```

## Systemd Service Configuration

Deploy `/etc/systemd/system/chronostar-keeper.service`:

```ini
[Unit]
Description=ChronoStar Keeper Service
After=network.target

[Service]
Type=simple
User=chronostar
WorkingDirectory=/opt/chronostar/keeper
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Enable and start service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable chronostar-keeper
sudo systemctl start chronostar-keeper
```

## Monitoring & Health Checks

## Scheduled Maintenance

`MAINTENANCE_WINDOW_UTC` uses `START/END` ISO-8601 timestamps in UTC. The
configured start must precede the end; invalid windows prevent the keeper from
starting. A maintenance window is for pausing *new* submissions only. Keep the
process and its health endpoints running so discovery, monitoring, and
confirmation of already-submitted transactions continue. On exit, recheck
on-chain eligibility before submitting overdue work because ledger deadlines
continue advancing during maintenance.

- **Health Endpoint**: `http://localhost:8080/health` (returns `200 OK` when active).
- **Log Inspection**: `journalctl -u chronostar-keeper -f -o cat`
- **Key Metrics**:
  - `keeper_balance_xlm`: Keeper account native XLM balance (alert if < 50 XLM).
  - `pending_executions`: Number of vaults eligible for release.
  - `execution_latency_ledgers`: Delay between target release ledger and actual on-chain transaction submission.

## Incident Response & Outages

1. **RPC Rate Limits / 429 Errors**: Switch `SOROBAN_RPC_URL` to secondary failover endpoint.
2. **Keeper Out of Funds**: Transfer XLM to keeper public key to cover transaction fees.
3. **High Fee Spike**: Increase `MAX_FEE_STROOPS` parameter during network congestion.

## Dry-Run Consistency Report (#643)

The dry-run report runs every watcher against one observed ledger snapshot
without submitting any transaction. It is useful before deploying a new keeper
version, after a network incident, and in scheduled monitoring routines.

### Running the report

```bash
# From the keeper/ directory
pnpm dry-run          # prints structured JSON to stdout
pnpm dry-run | jq .   # pretty-print with jq
```

Required environment variables are the same as for a live keeper run (see
`keeper/.env.example`).

### Output format

```json
{
  "generatedAt": "2026-12-19T13:00:00.000Z",
  "ledger": 12345678,
  "summary": {
    "eligible": 3,
    "skipped": 14,
    "duplicates": 0
  },
  "eligible": [
    { "watcher": "vault",  "id": 7,  "action": "release",      "releaseLedger": 12345670, "currentLedger": 12345678 },
    { "watcher": "stream", "id": 2,  "action": "tick",          "nextTick": 12345600,      "currentLedger": 12345678 },
    { "watcher": "dca",    "id": 11, "action": "execute_swap",  "nextExec": 12345000,      "currentLedger": 12345678 }
  ],
  "skipped": [
    { "watcher": "vault", "id": 1, "reason": "NOT_DUE",    "releaseLedger": 12399000, "currentLedger": 12345678 },
    { "watcher": "vault", "id": 3, "reason": "NOT_ACTIVE", "status": "Released" }
  ],
  "duplicates": []
}
```

### Skip reason codes

| Code | Meaning |
|------|---------|
| `NOT_ACTIVE` | Entry exists but its status is not `Active` |
| `NOT_DUE` | Active entry whose deadline is in the future |
| `NO_ENTRY` | Contract returned an empty entry for this id |
| `READ_ERROR` | RPC call failed; `detail` carries the error message |

### Duplicate claims

The `duplicates` array lists any `eligible` entries that appear more than once
(same watcher + id). A non-empty `duplicates` list indicates that two keeper
processes are seeing the same work unit; verify that coordination is active and
that only one keeper holds the claim for those entries.

### Programmatic use

```js
import { SorobanClient } from './src/soroban-client.js';
import { runDryRunReport } from './src/dry-run-report.js';

const client = new SorobanClient();
await client.init();

const report = await runDryRunReport(client, {
  vaultContractId:  process.env.VAULT_CONTRACT_ID,
  streamContractId: process.env.STREAM_CONTRACT_ID,
  dcaContractId:    process.env.DCA_CONTRACT_ID,
});

if (report.summary.duplicates > 0) {
  console.error('Duplicate claims detected — investigate coordination state');
  process.exit(1);
}
```

## Startup configuration checks

The keeper validates its configuration before it starts polling and exits with a list of every problem it found. Besides the numeric limits, it checks:

| Variable | Rule |
|----------|------|
| `STELLAR_RPC_URL` | Absolute `http://` or `https://` URL with a host. Values like `localhost:8000` or `ftp://...` are rejected. |
| `STELLAR_NETWORK_PASSPHRASE` | Must be non-empty. |
| `COORDINATOR_LOCK_TTL_LEDGERS` | Whole number from 1 to 1000, the coordinator contract's `MAX_LOCK_TTL_LEDGERS`. Values such as `20abc` or `1.5` are rejected, not truncated. |

## Health staleness threshold

`/healthz` marks a watcher stale when its last poll is older than `MAX_LEDGER_STALL_MS` (default 120000), the same threshold used for ledger-stall detection. The response includes `staleThresholdMs` (the effective value) and `staleWatcherNames`, so you can see which watcher tripped the check.

