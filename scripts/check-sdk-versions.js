#!/usr/bin/env node
/**
 * Reports @stellar/stellar-sdk version drift across workspaces (#712).
 *
 * For each workspace it reads the range declared in package.json and the
 * version actually locked in that workspace's package-lock.json, then
 * compares their major versions. It also checks that the SDK rows in
 * docs/.../version-compatibility.md list the same ranges as the manifests.
 *
 *   node scripts/check-sdk-versions.js            # exit 1 on any drift
 *   node scripts/check-sdk-versions.js --report   # print drift, exit 0
 *
 * In --report mode drift is printed as GitHub `::warning::` annotations so CI
 * surfaces it on the PR without blocking.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SDK = '@stellar/stellar-sdk';
export const WORKSPACES = ['backend', 'frontend', 'keeper'];
export const MATRIX_DOC = 'docs/src/content/docs/getting-started/version-compatibility.md';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Major version from a range or version such as "^17.1.0", "~13.3", "13.3.0". */
export function majorOf(spec) {
  const match = /(\d+)/.exec(String(spec ?? ''));
  return match ? Number(match[1]) : null;
}

/** Collects the declared range and locked version of the SDK per workspace. */
export function collectSdkVersions(root, workspaces = WORKSPACES) {
  return workspaces
    .map((name) => {
      const manifestPath = path.join(root, name, 'package.json');
      if (!existsSync(manifestPath)) return null;
      const manifest = readJson(manifestPath);
      const declared = manifest.dependencies?.[SDK] ?? manifest.devDependencies?.[SDK] ?? null;
      if (!declared) return null;
      const lockPath = path.join(root, name, 'package-lock.json');
      const locked = existsSync(lockPath)
        ? readJson(lockPath).packages?.[`node_modules/${SDK}`]?.version ?? null
        : null;
      return { workspace: name, declared, locked };
    })
    .filter(Boolean);
}

/** Reads `| Component | \`@stellar/stellar-sdk\` | \`range\` |` rows from the matrix. */
export function matrixRanges(markdown) {
  const rows = new Map();
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 4 || cells[2] !== `\`${SDK}\``) continue;
    const range = cells[3].replace(/`/g, '');
    for (const component of cells[1].split('/').map((c) => c.trim().toLowerCase())) {
      rows.set(component, range);
    }
  }
  return rows;
}

/** Returns a list of human-readable drift problems (empty when aligned). */
export function findDrift(entries, matrix = null) {
  const problems = [];
  const majors = new Set(entries.map((e) => majorOf(e.declared)));
  if (majors.size > 1) {
    problems.push(
      `${SDK} major versions differ across workspaces: ` +
        entries.map((e) => `${e.workspace}=${e.declared}`).join(', ')
    );
  }
  for (const e of entries) {
    if (e.locked && majorOf(e.locked) !== majorOf(e.declared)) {
      problems.push(`${e.workspace}: package.json declares ${e.declared} but package-lock.json has ${e.locked}`);
    }
    if (matrix) {
      const documented = matrix.get(e.workspace);
      if (!documented) {
        problems.push(`${e.workspace}: no ${SDK} row in ${MATRIX_DOC}`);
      } else if (documented !== e.declared) {
        problems.push(`${e.workspace}: ${MATRIX_DOC} lists ${documented} but package.json declares ${e.declared}`);
      }
    }
  }
  return problems;
}

export function main(argv = process.argv.slice(2), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')) {
  const report = argv.includes('--report');
  const entries = collectSdkVersions(root);
  const docPath = path.join(root, MATRIX_DOC);
  const matrix = existsSync(docPath) ? matrixRanges(readFileSync(docPath, 'utf8')) : null;
  const problems = findDrift(entries, matrix);

  for (const e of entries) {
    console.log(`${e.workspace.padEnd(9)} declared ${e.declared.padEnd(9)} locked ${e.locked ?? '(no lockfile)'}`);
  }
  if (problems.length === 0) {
    console.log(`[OK] ${SDK} is aligned across workspaces.`);
    return 0;
  }
  for (const p of problems) console.log(report ? `::warning::${p}` : `[DRIFT] ${p}`);
  return report ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
