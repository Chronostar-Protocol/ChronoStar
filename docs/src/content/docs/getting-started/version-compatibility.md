---
title: Version Compatibility Matrix
description: Supported runtime and SDK versions per component, and the upgrade policy.
---

This page is the single reference for version requirements across the ChronoStar monorepo. All entries are verified against the workspace manifests (`Cargo.toml`, `package.json`).

## Runtime versions

| Component | Runtime | Minimum version |
|-----------|---------|-----------------|
| Contracts | Rust stable | 1.81+ |
| Contracts | Soroban SDK | 22.0.0 |
| Backend API | Node.js | 22.0.0 |
| Frontend | Node.js | 22.0.0 |
| Keeper | Node.js | 22.0.0 |
| Docs | Node.js | 22.0.0 |

## SDK versions

| Component | Package | Version range |
|-----------|---------|---------------|
| Contracts | `soroban-sdk` | `22.0.0` |
| Backend | `@stellar/stellar-sdk` | `^13.0.0` |
| Frontend | `@stellar/stellar-sdk` | `^13.0.0` |
| Keeper | `@stellar/stellar-sdk` | `^17.1.0` |
| Keeper | `pino` | `^9.0.0` |
| Frontend | `next` | `^14.2.0` |
| Frontend | `react` | `^18.3.0` |
| Docs | `astro` | `^4.16.19` |

## Upgrade policy

- **Patch releases** (`x.y.Z`): update freely; no cross-component coordination required.
- **Minor releases** (`x.Y.0`): update individually per workspace; run the full test suite before merging.
- **Major releases** (`X.0.0`): coordinate across all workspaces in a single PR. Update this table in the same commit as the manifest change. Soroban SDK majors additionally require a contract re-audit.

### Stellar SDK alignment (#712)

The agreed target is **`@stellar/stellar-sdk` 17** for every workspace, the version the keeper already runs. Backend and frontend are still on 13. The APIs they use (`rpc`, `TransactionBuilder`, `Transaction`, `Account`, `MuxedAccount`, `Keypair`, `Address`, `StrKey`, `xdr`, `scValToNative`) exist with the same names in 17. Move them in one PR that bumps both manifests and regenerates `backend/package-lock.json`, `frontend/package-lock.json` and the root `package-lock.json` with `npm install`.

## Verifying against manifests

The SDK rows above are checked in CI by `scripts/check-sdk-versions.js`, which reads every workspace's `package.json` and `package-lock.json`:

```sh
# Run from repo root
node scripts/check-sdk-versions.js            # exit 1 on drift
node scripts/check-sdk-versions.js --report   # list drift as warnings, exit 0
```

It reports three kinds of drift: workspaces on different SDK majors, a lockfile whose locked major differs from its manifest, and an SDK row in this table that does not match the manifest. The `SDK Version Drift` workflow runs it in `--report` mode on every PR that touches a manifest or lockfile.

If you bump a version in a manifest, update the corresponding row in this table in the same PR.
