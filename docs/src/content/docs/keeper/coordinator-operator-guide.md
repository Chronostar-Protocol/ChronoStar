---
title: Coordinator Operator Guide
description: Register, renew, and release keeper claims with the coordinator contract. Covers setup, lifecycle tables, failure modes, and recovery steps.
---

## Overview

The keeper coordinator is an optional on-chain contract that grants mutual exclusion over vault/stream/DCA triggers when multiple keeper processes share the same network. Without coordination, two keepers can race and double-trigger the same schedule. With it, each keeper holds a time-bounded **claim** that only it can execute; the contract refuses a second claim while one is active.

Coordination is **opt-in**: if `COORDINATOR_CONTRACT_ID` is unset the keeper starts normally and skips every registration call.

---

## Prerequisites

| Item | Requirement |
|------|-------------|
| Keeper version | ≥ 1.0.0 |
| `COORDINATOR_CONTRACT_ID` | Deployed coordinator contract address |
| `KEEPER_SECRET_KEY` | Signing key with enough XLM for registration fee |
| Soroban RPC endpoint | `STELLAR_SOROBAN_RPC_URL` |

---

## Configuration

Add to the keeper `.env` or environment block:

```env
COORDINATOR_CONTRACT_ID=CXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
# All other required keeper variables also apply — see keeper/src/config.js
STELLAR_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
KEEPER_SECRET_KEY=SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

---

## Registration Lifecycle

```
boot → registerKeeper()
         │
         ├── already-registered  →  skip, start normally
         ├── registered          →  keeper holds active claim slot
         └── failed              →  logged as WARN; claims refused until fixed
                                     └── fix config/contract → restart keeper
```

| Phase | Function | Side effect |
|-------|----------|-------------|
| **Register** | `registerKeeper(client, cfg)` | On-chain entry created; keeper identity stored |
| **Claim** | `client.claimExecution(resource, id)` | Mutex acquired for one schedule execution |
| **Execute** | watcher action | Trigger sent to contract |
| **Release** | `client.releaseExecution(resource, id)` | Mutex freed; always called in `finally` |
| **Unregister** | `unregisterKeeper(client, cfg)` | Called on graceful shutdown; frees the slot |

---

## Claim Acquisition and Release

`runCoordinated` in `keeper/src/coordination.js` wraps every trigger:

```js
const executed = await runCoordinated(client, 'vault', entryId, async () => {
  await client.invokeContract(vaultContractId, 'trigger_vault', [entryId]);
});
// executed === false  →  another keeper holds the claim; skip silently
// executed === true   →  trigger sent and claim released
```

If a keeper crashes mid-execution the claim expires after the on-chain TTL (set in the coordinator contract). No manual cleanup is needed once the TTL passes.

---

## Expired Claim Behavior

| Scenario | Outcome |
|----------|---------|
| Keeper crashes before `releaseExecution` | Claim expires after on-chain TTL |
| Coordinator RPC unreachable | `claimExecution` throws → watcher skips entry; logged as WARN |
| Coordinator contract paused/frozen | Same as RPC unreachable |
| Two keepers claim same resource | Second call returns `false`; first retains claim |

---

## Contested Claim Recovery

If a claim is permanently stuck (e.g. a keeper was killed without shutdown and the TTL has not yet elapsed):

1. Wait for the on-chain TTL to expire — no action needed in most cases.
2. If the contract exposes an admin `force_release` instruction, call it with the coordinator admin key.
3. Restart the keeper; `registerKeeper` will find the slot available and re-register.

---

## Failure Symptoms and Fixes

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| `keeper registration with coordinator FAILED` in logs | Wrong contract ID or key lacks funds | Verify `COORDINATOR_CONTRACT_ID` and XLM balance |
| `claims will be refused` warning on every poll | Registration failed at boot | Fix config and restart |
| Keeper triggers nothing, no errors | Another keeper holds all claims | Check if second instance is running; stop duplicate |
| `claimExecution` throws on every entry | RPC endpoint down | Restore RPC; keeper resumes on next poll |

---

## Graceful Shutdown

The keeper calls `unregisterKeeper` on `SIGTERM`/`SIGINT`. This frees the coordinator slot immediately, allowing a replacement process to register without waiting for TTL expiry. Send `SIGTERM` rather than `SIGKILL` when rotating instances.

---

## Related references

- [Keeper Self-Hosting](/keeper/self-hosting/) — full keeper configuration reference
- [Operations Runbook](/keeper/operations-runbook/) — incident response procedures
- Contract source: `contract/keeper-coordinator/src/`
