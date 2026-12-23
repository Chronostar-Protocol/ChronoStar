#!/usr/bin/env node

/**
 * Deterministic shell script discovery and lint/format runner (#543).
 * Runs ShellCheck and shfmt over all tracked `.sh` scripts when available,
 * and verifies shebang + strict-mode conventions locally without credentials.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function discoverShellScripts(repoRoot = process.cwd()) {
  try {
    const out = execFileSync('git', ['ls-files', '*.sh', '**/*.sh'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    const files = out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .sort();
    if (files.length > 0) {
      return files;
    }
  } catch {
    // Fallback when not inside a git worktree
  }

  const scriptsDir = path.join(repoRoot, 'scripts');
  if (!fs.existsSync(scriptsDir)) {
    return [];
  }
  return fs
    .readdirSync(scriptsDir)
    .filter((f) => f.endsWith('.sh'))
    .map((f) => path.posix.join('scripts', f))
    .sort();
}

export function validateShellConventions(files, repoRoot = process.cwd()) {
  const errors = [];
  for (const rel of files) {
    const full = path.join(repoRoot, rel);
    const content = fs.readFileSync(full, 'utf8');
    const lines = content.split('\n');
    const first = lines[0] || '';
    if (!first.startsWith('#!/bin/bash') && !first.startsWith('#!/usr/bin/env bash')) {
      errors.push(`${rel}:1: Expected bash shebang (#!/bin/bash or #!/usr/bin/env bash)`);
    }
    if (!lines.slice(1, 5).some((l) => l.trim() === 'set -euo pipefail')) {
      errors.push(`${rel}:2: Expected strict mode 'set -euo pipefail' near top of script`);
    }
  }
  return errors;
}

function hasBinary(bin) {
  try {
    execFileSync('which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && process.argv[1].endsWith('lint-shell.js')) {
  const files = discoverShellScripts();
  if (files.length === 0) {
    console.log('No tracked shell scripts found.');
    process.exit(0);
  }

  console.log(`Checking ${files.length} tracked shell script(s): ${files.join(', ')}`);
  const conventionErrors = validateShellConventions(files);
  if (conventionErrors.length > 0) {
    for (const err of conventionErrors) {
      console.error(err);
    }
    process.exit(1);
  }

  if (hasBinary('shellcheck')) {
    execFileSync('shellcheck', ['-S', 'warning', ...files], { stdio: 'inherit' });
  } else {
    console.log('shellcheck not installed locally; convention checks passed.');
  }

  if (hasBinary('shfmt')) {
    execFileSync('shfmt', ['-i', '2', '-ci', '-d', ...files], { stdio: 'inherit' });
  } else {
    console.log('shfmt not installed locally; skipping format diff.');
  }

  console.log('Shell lint & convention checks passed.');
}
