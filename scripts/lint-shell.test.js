import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverShellScripts, validateShellConventions } from './lint-shell.js';

test('Shell Script Lint (#543) discovers tracked shell scripts deterministically', () => {
  const scripts = discoverShellScripts();
  assert.ok(scripts.includes('scripts/deploy-all.sh'));
  assert.ok(scripts.includes('scripts/generate-contract-specs.sh'));
  const sorted = [...scripts].sort();
  assert.deepEqual(scripts, sorted);
});

test('Shell Script Lint (#543) validates bash shebang and strict mode on all scripts', () => {
  const scripts = discoverShellScripts();
  const errors = validateShellConventions(scripts);
  assert.deepEqual(errors, []);
});
