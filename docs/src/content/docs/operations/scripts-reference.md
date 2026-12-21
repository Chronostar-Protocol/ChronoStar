---
title: Repository Scripts Reference
description: Every operational script in the ChronoStar monorepo — purpose, required environment, expected artifacts, and whether it mutates external state.
---

Scripts live in three locations:

- `scripts/` — repo-root CI and deployment scripts
- `keeper/` (npm scripts) — keeper process management
- `contract/` — Rust/Cargo build steps called by the scripts above

Legend: **⚠ mutates** = writes to disk, deploys on-chain, or modifies external state.

---

## `scripts/deploy-all.sh` ⚠

Builds all three Soroban contracts and deploys them to the target network in a single pass.

| Item | Value |
|------|-------|
| **Usage** | `scripts/deploy-all.sh [--dry-run] [testnet\|mainnet]` (runs under bash via its shebang) |
| **Arguments** | `NETWORK` positional arg (default `testnet`); `--dry-run` prints the build and deploy commands without submitting anything |
| **Environment** | `stellar` CLI on PATH (or `STELLAR_CLI`); `STELLAR_DEPLOYER`, the Stellar CLI identity alias used as `--source` (default `deployer`), which must exist and be funded with XLM. The script checks the identity before building and exits with a clear error if it is missing. `DRY_RUN=1` is the same as `--dry-run` |
| **Artifacts** | Prints three contract IDs (`VAULT_ID`, `STREAM_ID`, `DCA_ID`) to stdout |
| **Mutates** | Yes — submits deploy transactions on-chain |
| **Notes** | Runs with `set -euo pipefail`: any failed command, including the build, stops the script before later contracts are deployed. Covered by `scripts/deploy-all.test.js` |

---

## `scripts/generate-contract-specs.sh`

Regenerates the JSON ABI specs for all contracts from the compiled WASM.

| Item | Value |
|------|-------|
| **Usage** | `bash scripts/generate-contract-specs.sh` (`--list` prints the contract crates and exits) |
| **Environment** | `cargo`, the `stellar` CLI and **`python3`** on PATH (override the interpreter with `PYTHON`). A bare `python` is not required |
| **Artifacts** | `contract/*/spec.json` files |
| **Mutates** | Writes local files only |

---

## `scripts/seed.js` ⚠

Deploys contracts to a local sandbox or testnet and seeds them with representative data for integration tests.

| Item | Value |
|------|-------|
| **Usage** | `node scripts/seed.js [--skip-coordinator]` |
| **Environment** | `STELLAR_RPC_URL` (default `http://localhost:8000/soroban/rpc`), `STELLAR_NETWORK_PASSPHRASE`, `SEED_SOURCE`, `SEED_RECIPIENT_A`, `SEED_RECIPIENT_B`, `VAULT_CONTRACT_ID` / `STREAM_CONTRACT_ID` / `DCA_CONTRACT_ID` (reuse deployed contracts), `COORDINATOR_CONTRACT_ID`, `SEED_KEEPER` (default `chrono-keeper`), `SEED_SKIP_COORDINATOR=1` |
| **Artifacts** | Prints a JSON summary with deployed contract IDs and per-run `counts`. It tries to create 1 vault, 2 streams and 1 DCA policy, and registers one keeper with the coordinator |
| **Counts** | For each of `vaults`, `streams`, `dcas` and `coordinatorRegistrations`, the summary reports `created`, `skipped` and `failed` for **this run**, plus `errors` and `skipped` reasons. A failed record does not stop the others, and the script exits 1 if any record failed |
| **Coordinator** | Uses `COORDINATOR_CONTRACT_ID`, or deploys `keeper_coordinator.wasm` if it is built. If neither exists, the step is reported as skipped, not failed. Registration checks `is_registered` first, so re-running never registers the keeper twice. Pass `--skip-coordinator` or set `SEED_SKIP_COORDINATOR=1` to leave it out |
| **Mutates** | Yes — deploys contracts and submits setup transactions |

---

## `scripts/check-contracts.js`

Verifies that the three deployed contract IDs are reachable and return expected ledger data.

| Item | Value |
|------|-------|
| **Usage** | `node scripts/check-contracts.js` |
| **Environment** | `STELLAR_RPC_URL`, `VAULT_CONTRACT_ID`, `STREAM_CONTRACT_ID`, `DCA_CONTRACT_ID` |
| **Artifacts** | Prints OK / FAIL per contract to stdout; exits non-zero on any failure |
| **Mutates** | No — read-only RPC calls |

---

## `scripts/check-engines.js`

Enforces Node.js engine version requirements across all packages in the monorepo.

| Item | Value |
|------|-------|
| **Usage** | `node scripts/check-engines.js` |
| **Environment** | Node.js runtime only |
| **Artifacts** | Prints version compliance table; exits non-zero on mismatch |
| **Mutates** | No |
| **CI use** | Run as a pre-install gate in CI |

---

## `scripts/check-wasm-budget.js`

Measures compiled WASM sizes and enforces per-contract byte budgets (ScheduleVault ≤ 64 KB, RecurringStream ≤ 64 KB, DCAPolicy ≤ 64 KB).

| Item | Value |
|------|-------|
| **Usage** | `node scripts/check-wasm-budget.js` |
| **Environment** | Contracts must be built (`stellar contract build` or `cargo build`); WASM files at `contract/*/target/wasm32-unknown-unknown/release/*.wasm` |
| **Artifacts** | Prints size table and PASS/FAIL per contract; exits non-zero if any budget exceeded |
| **Mutates** | No |
| **CI use** | Blocks merge if any WASM exceeds its budget |

---

## `scripts/generate-license-inventory.js`

Scans all packages and emits a machine-readable SPDX license inventory.

| Item | Value |
|------|-------|
| **Usage** | `node scripts/generate-license-inventory.js` |
| **Environment** | Node.js; run from repo root with `node_modules` installed |
| **Artifacts** | Prints JSON inventory to stdout; redirect to `license-inventory.json` as needed |
| **Mutates** | No |

---

## `scripts/lint-workflows.js`

Validates all `.github/workflows/*.yml` files for syntax errors, expression correctness, and pinned action SHAs.

| Item | Value |
|------|-------|
| **Usage** | `node scripts/lint-workflows.js` |
| **Environment** | Node.js; no network access required |
| **Artifacts** | Prints per-file results; exits non-zero on any finding |
| **Mutates** | No |
| **CI use** | Required to pass on every PR that touches `.github/workflows/` |

---

## Keeper npm scripts

Run all keeper scripts from the `keeper/` directory.

| Script | Command | Description | Mutates |
|--------|---------|-------------|---------|
| **start** | `npm start` | Run keeper in production mode | Yes — triggers on-chain |
| **dev** | `npm run dev` | Run keeper with `--watch` for local iteration | Yes — triggers on-chain |
| **dry-run** | `npm run dry-run` | Print a JSON consistency report across all watchers (read-only; never invokes contracts) | No |
| **test** | `npm test` | Run all keeper unit tests with Node.js built-in test runner | No |
| **lint** | `npm run lint` | ESLint across `keeper/src/` | No |
| **format** | `npm run format` | Prettier write pass | Writes local files |
| **format:check** | `npm run format:check` | Prettier check only (CI-safe) | No |

---

## CI script coverage check

A missing-scripts check is enforced in CI: any script added to `scripts/` or `keeper/src/` that is not documented in this page will cause the CI scripts-reference job to fail. To add a new script:

1. Add the file under `scripts/` or as a keeper npm script.
2. Add a row to the appropriate table above.
3. Open a PR — the CI job will confirm the table is complete.
