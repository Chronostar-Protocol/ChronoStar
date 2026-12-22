import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'deploy-all.sh');

/**
 * Runs deploy-all.sh against a fake `stellar` CLI that logs every call.
 * FAKE_KNOWN lists identities that exist; FAKE_FAIL names a subcommand
 * ("build" or "deploy") that should fail.
 */
function runDeploy(args, { known = 'deployer', fail = '', env = {} } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'deploy-all-'));
  const log = path.join(dir, 'calls.log');
  const fake = path.join(dir, 'stellar');
  writeFileSync(
    fake,
    `#!/usr/bin/env bash
echo "$*" >> "${log}"
if [[ "$1" == "keys" && "$2" == "address" ]]; then
  for k in $FAKE_KNOWN; do [[ "$k" == "$3" ]] && { echo "GFAKEADDRESS"; exit 0; }; done
  echo "error: identity not found" >&2; exit 1
fi
if [[ "$1 $2" == "contract build" && "$FAKE_FAIL" == "build" ]]; then echo "build failed" >&2; exit 101; fi
if [[ "$1 $2" == "contract deploy" ]]; then
  [[ "$FAKE_FAIL" == "deploy" ]] && { echo "deploy failed" >&2; exit 1; }
  echo "CFAKECONTRACT"
fi
exit 0
`
  );
  chmodSync(fake, 0o755);
  const result = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_KNOWN: known, FAKE_FAIL: fail, DRY_RUN: '', STELLAR_DEPLOYER: '', ...env },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : [];
  rmSync(dir, { recursive: true, force: true });
  return { ...result, calls };
}

describe('deploy-all.sh', () => {
  it('starts with a bash shebang and enables strict mode (#704, #707)', () => {
    const text = readFileSync(SCRIPT, 'utf8');
    assert.match(text.split('\n')[0], /^#!\/usr\/bin\/env bash$/);
    assert.match(text, /^set -euo pipefail$/m);
  });

  it('dry run prints the deploy commands and submits nothing', () => {
    const r = runDeploy(['--dry-run', 'testnet']);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /\[dry-run\] stellar contract build/);
    assert.match(r.stderr, /\[dry-run\] stellar contract deploy .*--source deployer --network testnet/);
    assert.deepStrictEqual(r.calls, ['keys address deployer']);
  });

  it('dry run stops early when the deployer identity is missing (#706, #707)', () => {
    const r = runDeploy(['--dry-run'], { known: 'someone-else' });
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /Stellar identity 'deployer' not found/);
    assert.doesNotMatch(r.stdout, /Building all contracts/);
  });

  it('uses STELLAR_DEPLOYER as the source identity (#706)', () => {
    const r = runDeploy(['--dry-run', 'mainnet'], { known: 'ops-key', env: { STELLAR_DEPLOYER: 'ops-key' } });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stderr, /--source ops-key --network mainnet/);
  });

  it('a failed build stops the script before any deploy (#707)', () => {
    const r = runDeploy(['testnet'], { fail: 'build' });
    assert.notStrictEqual(r.status, 0);
    assert.ok(r.calls.includes('contract build'));
    assert.ok(!r.calls.some((c) => c.startsWith('contract deploy')), r.calls.join('\n'));
    assert.doesNotMatch(r.stdout, /Deployment Complete/);
  });

  it('a failed first deploy stops the remaining deploys (#707)', () => {
    const r = runDeploy(['testnet'], { fail: 'deploy' });
    assert.notStrictEqual(r.status, 0);
    assert.strictEqual(r.calls.filter((c) => c.startsWith('contract deploy')).length, 1);
    assert.doesNotMatch(r.stdout, /STREAM_CONTRACT_ID/);
  });

  it('deploys all three contracts on success', () => {
    const r = runDeploy(['testnet']);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.calls.filter((c) => c.startsWith('contract deploy')).length, 3);
    assert.match(r.stdout, /DCA_CONTRACT_ID=CFAKECONTRACT/);
  });
});
