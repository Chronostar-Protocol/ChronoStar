---
title: Event-Store Backup and Restore
description: Commands, verification steps, retention policy, and incident recovery for the keeper event store (transaction journal).
---

## Overview

The keeper maintains a local **transaction journal** (`keeper/src/journal.js`) that records every on-chain trigger attempt — hash, status, timestamp, and retry count. This journal is the authoritative record of what the keeper has sent; losing it means the keeper may re-trigger already-processed schedules on restart.

Back up the journal before any keeper upgrade, host migration, or ledger rollback.

---

## Backup

### Manual backup

```bash
# Default journal path
cp .keeper-journal.json .keeper-journal.$(date +%Y%m%d-%H%M%S).bak

# Custom journal path (set via KEEPER_JOURNAL_PATH)
cp "$KEEPER_JOURNAL_PATH" "${KEEPER_JOURNAL_PATH}.$(date +%Y%m%d-%H%M%S).bak"
```

### Scripted backup (npm)

```bash
cd keeper
node src/event-store-backup.js --out ./backups/
```

The script writes a timestamped file to `--out` and exits `0` on success or `1` on any I/O error. It **never modifies** the live journal.

### Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `KEEPER_JOURNAL_PATH` | No | Path to the journal file; defaults to `.keeper-journal.json` in the working directory |
| `BACKUP_RETENTION_DAYS` | No | Passed to retention pruning (see below); defaults to `30` |

---

## Integrity Verification

After creating a backup, confirm the file is valid JSON and that the entry count is non-zero:

```bash
# Validate JSON
node -e "const d = require('./backups/YOURFILE.bak'); console.log('entries:', Array.isArray(d) ? d.length : d.entries?.length)"

# Quick schema check — every entry must have txHash and timestamp
node -e "
const raw = require('./backups/YOURFILE.bak');
const entries = Array.isArray(raw) ? raw : raw.entries;
const bad = entries.filter(e => !e.txHash || !e.timestamp);
console.log(bad.length === 0 ? 'OK' : bad.length + ' invalid entries');
"
```

A healthy backup prints `OK` and a non-zero entry count.

---

## Restore

Stop the keeper **before** restoring to avoid write conflicts:

```bash
# 1. Stop the keeper
kill -TERM $(pgrep -f "node src/index.js")

# 2. Replace live journal with backup
cp ./backups/YOURFILE.bak .keeper-journal.json

# 3. Verify restored file
node -e "const d = require('./.keeper-journal.json'); console.log('restored entries:', (Array.isArray(d) ? d : d.entries).length)"

# 4. Restart keeper
npm start
```

After restart the keeper loads the restored journal and skips any entry whose `txHash` is already confirmed on-chain.

### Restore rehearsal (disposable data)

To rehearse the restore procedure without touching production data:

```bash
# Create a throwaway copy
cp .keeper-journal.json /tmp/journal-rehearsal.json

# Simulate restore
cp ./backups/YOURFILE.bak /tmp/journal-rehearsal.json

# Inspect
node -e "const d = require('/tmp/journal-rehearsal.json'); console.log((Array.isArray(d) ? d : d.entries).length, 'entries')"

# Clean up
rm /tmp/journal-rehearsal.json
```

---

## Retention Policy

Keep at least **30 days** of daily backups. The keeper journal is append-and-prune (capped at `maxEntries`, default 500), so individual backup files are small.

Prune backups older than 30 days:

```bash
find ./backups/ -name "*.bak" -mtime +30 -delete
```

> **Secret handling:** The journal contains transaction hashes and schedule IDs but no signing keys. Backups do not require encryption, but restrict read access to the keeper service account: `chmod 600 ./backups/*.bak`.

---

## Incident Recovery

| Scenario | Recovery action |
|----------|----------------|
| Journal file deleted | Restore from latest backup; keeper re-scans on-chain state to skip confirmed entries |
| Journal corrupted (invalid JSON) | Restore from latest backup |
| Host lost, no backup | Delete journal; keeper starts fresh — monitor for duplicate triggers for one poll cycle and check on-chain idempotency guards |
| Backup file itself corrupted | Try the previous day's backup; verify with integrity check above |

---

## Related references

- [Operations Runbook](/keeper/operations-runbook/) — general incident response
- [Keeper Self-Hosting](/keeper/self-hosting/) — KEEPER_JOURNAL_PATH and other config variables
