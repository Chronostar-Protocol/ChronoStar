import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkWasmBudgets, DEFAULT_BUDGETS } from './check-wasm-budget.js';

describe('WASM Size Budget Enforcement (#438)', () => {
  it('passes when all contracts are within budget', () => {
    const mockSizes = {
      schedule_vault: 45_000,
      recurring_stream: 48_000,
      dca_policy: 52_000,
      keeper_coordinator: 30_000,
    };

    const res = checkWasmBudgets({ mockSizes });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.violations.length, 0);
    assert.strictEqual(res.report.length, 4);
    assert.match(res.md, /# Contract WASM Size Budget Report/);
  });

  it('fails with offending contract name when budget is exceeded', () => {
    const mockSizes = {
      schedule_vault: 70_000, // Budget is 65_536
      recurring_stream: 48_000,
      dca_policy: 52_000,
      keeper_coordinator: 30_000,
    };

    const res = checkWasmBudgets({ mockSizes });
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.violations.length, 1);
    assert.strictEqual(res.violations[0].name, 'schedule_vault');
    assert.strictEqual(res.violations[0].status, 'EXCEEDED');
    assert.ok(res.violations[0].diff > 0);
  });
});

describe('WASM artifact discovery and CLI exit status (#719)', () => {
  const cli = fileURLToPath(new URL('./check-wasm-budget.js', import.meta.url));

  function fixture(t) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'chrono-wasm-test-'));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const dir = path.join(cwd, 'contract/target/wasm32-unknown-unknown/release');
    fs.mkdirSync(dir, { recursive: true });
    return { cwd, dir };
  }

  it('reports all artifacts present and exits zero for a complete build', (t) => {
    const { cwd, dir } = fixture(t);
    for (const name of Object.keys(DEFAULT_BUDGETS)) {
      fs.writeFileSync(path.join(dir, name + '.wasm'), Buffer.alloc(8));
    }
    const proc = spawnSync(process.execPath, [cli], { cwd, encoding: 'utf8' });
    assert.equal(proc.status, 0, proc.stderr);
    const report = JSON.parse(fs.readFileSync(path.join(cwd, 'wasm-size-report.json'), 'utf8'));
    assert.equal(report.report.length, 4);
    assert.ok(report.report.every((entry) => entry.status === 'PASS' && entry.path));
    assert.equal(report.violations.length, 0);
  });

  it('writes both reports and exits one for a partial build', (t) => {
    const { cwd, dir } = fixture(t);
    fs.writeFileSync(path.join(dir, 'schedule_vault.wasm'), Buffer.alloc(8));
    fs.mkdirSync(path.join(dir, 'recurring_stream.wasm'));
    const proc = spawnSync(process.execPath, [cli], { cwd, encoding: 'utf8' });
    assert.equal(proc.status, 1);
    assert.match(proc.stderr, /recurring_stream.wasm: expected artifact not found/);
    const json = JSON.parse(fs.readFileSync(path.join(cwd, 'wasm-size-report.json'), 'utf8'));
    assert.equal(json.violations.length, 3);
    assert.equal(json.report.find(({ name }) => name === 'schedule_vault').status, 'PASS');
    const md = fs.readFileSync(path.join(cwd, 'wasm-size-report.md'), 'utf8');
    assert.match(md, /recurring_stream.wasm.*MISSING/);
    assert.match(md, /schedule_vault.wasm.*PASS.*contract\/target/);
  });
});
