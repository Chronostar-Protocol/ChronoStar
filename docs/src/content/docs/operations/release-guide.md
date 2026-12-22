---
title: Release and Changelog Maintenance Guide
description: How to cut a ChronoStar release, write changelog entries, verify published artifacts, and handle hotfixes.
---

# Release and Changelog Maintenance Guide

This guide documents the full release lifecycle for ChronoStar, from deciding
the release scope through changelog entry authorship, tagging, artifact
verification, and rollback.

---

## Release roles

| Role | Responsibility |
|------|---------------|
| **Release manager** | Decides the scope, drafts the tag, and coordinates the release window. Usually the maintainer who authored the largest set of changes. |
| **Reviewer** | A second maintainer who approves the changelog diff and the tag before it is pushed. No self-merge. |
| **On-call** | Monitors deployment for 24 hours after a release and owns any hotfix decision. |

---

## Versioning policy

ChronoStar follows [Semantic Versioning 2.0.0](https://semver.org/):

| Increment | When |
|-----------|------|
| `PATCH` (0.0.**x**) | Backward-compatible bug fixes only. No new contract entry-points or keeper behaviour changes. |
| `MINOR` (0.**x**.0) | New features that are backward-compatible. New keeper commands, new contract query entry-points, new frontend pages. |
| `MAJOR` (**x**.0.0) | Breaking contract interface changes, storage migration, or keeper configuration schema changes. |

> When in doubt, go MINOR. Callers that depend on the existing interface should
> not be surprised by a PATCH bump.

---

## Changelog entry format

Entries follow the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
conventions already established in `CHANGELOG.md`. Every entry belongs to one
of these headings under the release version:

- `### Added` — new features, entry-points, CLI commands, pages.
- `### Changed` — modifications to existing behaviour.
- `### Deprecated` — features that will be removed in a future version.
- `### Removed` — features that have been removed.
- `### Fixed` — bug fixes.
- `### Security` — vulnerability patches.

**Entry format:**

```markdown
- Brief imperative sentence describing the change (`fix`, `add`, `remove`, …).
  Link the PR or issue number at the end: (#NNN)
```

One bullet per logical change. Do not combine unrelated fixes into a single
bullet.

---

## Step-by-step release process

### 1. Choose the scope

Review all merged PRs since the last tag:

```bash
git log v0.1.0..HEAD --oneline --merges
```

Decide the version increment (PATCH / MINOR / MAJOR) using the table above.

### 2. Update CHANGELOG.md

Move items from `## [Unreleased]` into a new dated release section:

```markdown
## [0.2.0] — 2026-12-23

### Added
- Dry-run consistency report across all keeper watchers. (#643)

### Fixed
- Dashboard tab URL parameter ignored on hard refresh. (#642)
```

Restore an empty `## [Unreleased]` section at the top for the next cycle.

### 3. Update version fields

```bash
# Root package.json
npm version 0.2.0 --no-git-tag-version

# Frontend
cd frontend && npm version 0.2.0 --no-git-tag-version && cd ..

# Keeper
cd keeper && npm version 0.2.0 --no-git-tag-version && cd ..
```

For Rust contracts the version lives in each `Cargo.toml`:

```toml
[package]
version = "0.2.0"
```

### 4. Open and merge the release PR

Commit the version bumps and changelog update on a branch named
`release/vX.Y.Z`, open a pull request, and get one reviewer approval before
merging. The PR title format: `chore: release vX.Y.Z`.

### 5. Tag and push

After the release PR is merged:

```bash
git checkout master && git pull
git tag -a v0.2.0 -m "Release v0.2.0"
git push origin v0.2.0
```

> **Never force-push a tag** that has already been pushed. Create a new patch
> release instead if a tag was pushed incorrectly.

### 6. Verify published artifacts

After CI completes on the tag:

| Artifact | Verification |
|----------|-------------|
| Smart contract WASM | Download from the CI `Build optimized release contracts` job. Run `stellar contract info --wasm <file>` and confirm the contract name and spec. Check WASM size is under 125 KB. |
| Frontend deployment | Open the deployment preview URL and confirm the version string in the footer matches the tag. |
| Keeper Docker image | Pull `ghcr.io/chronostar-protocol/keeper:v0.2.0` (if published) and run `docker run --rm keeper:v0.2.0 node -e "import('./src/config.js').then(m => console.log(m.VERSION))"`. |
| npm packages | `npm show chronostar-keeper@0.2.0 version` (if published to npm). |

---

## Hotfix process

A hotfix addresses a critical bug or security issue that cannot wait for the
next scheduled release.

1. Branch from the release tag, **not** from `master` (unless master is clean):

   ```bash
   git checkout -b hotfix/v0.1.1 v0.1.0
   ```

2. Apply the minimum change needed to fix the issue.

3. Add a `### Fixed` entry under a new `## [0.1.1]` section in
   `CHANGELOG.md`. Do **not** move unrelated `[Unreleased]` items into the
   hotfix release.

4. Merge the hotfix branch to `master` **and** to any maintenance branches
   (if any), then tag `v0.1.1`.

5. If the hotfix touches a smart contract, re-verify the WASM and re-deploy
   to testnet before mainnet. Record the new contract ID in `contract/DEPLOY.md`.

---

## Rollback procedure

### Frontend

Re-deploy the previous tag's build from the CI artifact or trigger a Vercel
rollback from the deployment dashboard.

### Keeper

```bash
docker pull ghcr.io/chronostar-protocol/keeper:v0.1.0
docker stop keeper && docker rm keeper
docker run -d --name keeper --env-file .env \
  ghcr.io/chronostar-protocol/keeper:v0.1.0
```

### Smart contracts

Smart contract rollback is not possible via re-deploy alone if the new version
migrated storage. Steps:

1. Identify the last known-good contract address from `contract/DEPLOY.md`.
2. Update the keeper's `VAULT_CONTRACT_ID`, `STREAM_CONTRACT_ID`, and
   `DCA_CONTRACT_ID` environment variables to point to the previous deployment.
3. Restart the keeper.
4. File a postmortem issue documenting the incident and what migration steps
   are required before the next attempt.

---

## Checklist (copy into your release PR)

```markdown
- [ ] CHANGELOG.md updated (Unreleased → vX.Y.Z with date)
- [ ] Version bumped in root package.json, frontend/package.json, keeper/package.json, and Cargo.toml files
- [ ] One reviewer approved this PR
- [ ] Tag pushed: `git tag -a vX.Y.Z -m "Release vX.Y.Z" && git push origin vX.Y.Z`
- [ ] CI passed on the tag commit
- [ ] Contract WASM verified (size < 125 KB, correct spec)
- [ ] Frontend deployment verified (version in footer matches)
- [ ] On-call rotation notified
```


## Contract CI gates

Contract CI requires the tests and coverage report generation to succeed. The
coverage step fails if Tarpaulin cannot run the tests or produce a nonempty
Cobertura report; there is no percentage threshold in this gate. CI attempts
to upload any generated report even when the test/coverage job fails.

The size-budget job builds optimized artifacts with the Rust version pinned
in the contract directory and logs that version. Every configured WASM
artifact must exist and be within its byte limit. Missing files are listed
in the report and fail the job just like oversized files.
