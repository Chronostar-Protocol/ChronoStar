# Release and Changelog Maintenance Guide

This guide documents the end-to-end release process for ChronoStar: choosing release scope, writing changelog entries, tagging, and verifying published artifacts.

---

## 1. Deciding release scope

ChronoStar follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

| Change type | Version bump |
|---|---|
| Breaking contract interface or keeper API change | Major (`X.0.0`) |
| New feature, backward-compatible | Minor (`x.Y.0`) |
| Bug fix, docs, dependency update | Patch (`x.y.Z`) |

**Who decides?** The maintainer who opens the release PR is responsible for scope. For ambiguous changes, open a discussion issue first.

---

## 2. Writing a changelog entry

All changes go into `CHANGELOG.md` under `## [Unreleased]` during development. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

### Subsections

- **Added** — new features or files
- **Changed** — changes to existing behavior
- **Deprecated** — features that will be removed
- **Removed** — removed features
- **Fixed** — bug fixes
- **Security** — security patches

### Rules

- One bullet per logical change.
- Reference the GitHub issue or PR number at the end of the line: `(#123)`.
- Write in past tense: "Added X", "Fixed Y".
- Do not add entries for internal refactors invisible to users.

**Example:**

```markdown
## [Unreleased]

### Added
- Dry-run consistency report across watchers (`keeper/src/dry-run-report.js`) (#643)

### Fixed
- Dashboard tab and role-filter selections now survive page reload via URL params (#642, #644)
```

---

## 3. Preparing a release

1. **Create a release branch** from `master`:
   ```bash
   git checkout master && git pull
   git checkout -b release/v1.2.3
   ```

2. **Promote `[Unreleased]` to a versioned section** in `CHANGELOG.md`:
   ```markdown
   ## [1.2.3] - 2026-12-19

   ### Fixed
   - …
   ```
   Add a new empty `## [Unreleased]` above it.

3. **Bump version fields** in every `package.json` and `Cargo.toml` that ships as a published artifact.

4. **Open a PR** titled `release: v1.2.3` targeting `master`. The PR body should quote the new changelog section. Requires at least one maintainer approval.

---

## 4. Tagging and publishing

After the release PR is merged:

```bash
git checkout master && git pull
git tag -a v1.2.3 -m "release: v1.2.3"
git push origin v1.2.3
```

The `release` GitHub Actions workflow triggers on `v*` tags and:
- Runs the full test suite (`cargo test`, `pnpm test`)
- Builds the keeper Docker image and pushes to the container registry
- Builds the frontend production bundle
- Creates a GitHub Release with the changelog section as the body

---

## 5. Verifying published artifacts

After the workflow completes, confirm:

| Artifact | How to verify |
|---|---|
| GitHub Release | Visit the Releases page; body must match the changelog section; assets attached |
| Docker image | `docker pull ghcr.io/chronostar-protocol/keeper:v1.2.3` and `docker run --rm … keeper --version` |
| Frontend | Deploy preview URL in the release PR; smoke-test vault, stream, and DCA flows |
| Contract WASM | Each `*.wasm` in release assets must be under 55 KB (CI enforces this) |

---

## 6. Hotfixes

For urgent patches against a released tag:

1. Branch from the tag: `git checkout -b hotfix/v1.2.4 v1.2.3`
2. Apply and commit the fix.
3. Add a `## [1.2.4]` section to `CHANGELOG.md` with a **Fixed** entry.
4. PR → merge → tag → push, same as a normal release.

Hotfix entries are **also** cherry-picked into `master` so `[Unreleased]` stays current.

---

## 7. Roles and responsibilities

| Role | Responsibility |
|---|---|
| Contributor | Adds `[Unreleased]` entries in every PR that changes user-visible behavior |
| Reviewer | Verifies the changelog entry is accurate and correctly categorized before approving |
| Maintainer | Owns the release branch, version bump, tag, and artifact verification |
