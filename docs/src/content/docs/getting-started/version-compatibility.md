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
| Backend / Keeper | `@stellar/stellar-sdk` | `^17.1.0` |
| Keeper | `pino` | `^9.0.0` |
| Frontend | `next` | `^14.2.0` |
| Frontend | `react` | `^18.3.0` |
| Docs | `astro` | `^4.16.19` |

## Upgrade policy

- **Patch releases** (`x.y.Z`): update freely; no cross-component coordination required.
- **Minor releases** (`x.Y.0`): update individually per workspace; run the full test suite before merging.
- **Major releases** (`X.0.0`): coordinate across all workspaces in a single PR. Update this table in the same commit as the manifest change. Soroban SDK majors additionally require a contract re-audit.

## Verifying against manifests

The table above is kept accurate by CI. The check script reads each manifest and fails if a declared minimum is older than what appears here:

```sh
# Run from repo root
node scripts/check-version-matrix.js
```

If you bump a version in a manifest, update the corresponding row in this table in the same PR.
