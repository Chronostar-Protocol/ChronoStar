import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTally, defaultConfig, seed } from './seed.js';

const G = (c) => `G${c.repeat(55)}`;
const C = (c) => `C${c.repeat(55)}`;

/**
 * A fake `stellar` CLI. `fail` lists contract methods that should fail;
 * `registered` is the coordinator's registration state, shared across runs
 * so tests can re-run the seed against the same "network".
 */
function fakeCli({ fail = [], network = { registered: new Set() } } = {}) {
  const calls = [];
  const ok = (stdout = '') => ({ ok: true, stdout, stderr: '', output: stdout, code: 0 });
  const err = (msg) => ({ ok: false, stdout: '', stderr: msg, output: msg, code: 1 });
  const run = (args) => {
    calls.push(args);
    const [group, action] = args;
    if (group === 'keys' && action === 'address') {
      return ok({ 'chrono-deployer': G('A'), 'chrono-recipient-a': G('B'), 'chrono-recipient-b': G('D'), 'chrono-keeper': G('K') }[args[2]]);
    }
    if (group === 'keys') return ok();
    if (group === 'contract' && action === 'id') return ok(C('T'));
    if (group === 'contract' && action === 'deploy') return ok(C('Q'));
    if (group === 'contract' && action === 'invoke') {
      const method = args[args.indexOf('--') + 1];
      if (fail.includes(method)) return err(`${method} exploded`);
      if (method === 'current_ledger') return ok('100');
      if (method === 'is_registered') {
        const keeper = args[args.indexOf('--keeper') + 1];
        return ok(network.registered.has(keeper) ? 'true' : 'false');
      }
      if (method === 'register') {
        network.registered.add(args[args.indexOf('--keeper') + 1]);
        return ok();
      }
      return ok();
    }
    return err(`unexpected ${args.join(' ')}`);
  };
  return { run, calls, network };
}

const emptyRoot = () => mkdtempSync(path.join(tmpdir(), 'seed-root-'));
const methodCalls = (calls, method) => calls.filter((a) => a[a.indexOf('--') + 1] === method).length;

function cfg(overrides = {}) {
  return {
    ...defaultConfig,
    vaultContractId: C('V'),
    streamContractId: C('S'),
    dcaContractId: C('P'),
    coordinatorContractId: '',
    skipCoordinator: false,
    ...overrides,
  };
}

describe('seed summary counts (#710)', () => {
  it('starts every record type at zero', () => {
    const { counts } = createTally();
    assert.deepStrictEqual(counts.streams, { created: 0, skipped: 0, failed: 0 });
  });

  it('counts what a full run actually created', async () => {
    const root = emptyRoot();
    try {
      const cli = fakeCli();
      const summary = await seed({ config: cfg({ repoRoot: root }), runCli: cli.run });
      assert.strictEqual(summary.ok, true);
      assert.deepStrictEqual(summary.counts.vaults, { created: 1, skipped: 0, failed: 0 });
      assert.deepStrictEqual(summary.counts.streams, { created: 2, skipped: 0, failed: 0 });
      assert.deepStrictEqual(summary.counts.dcas, { created: 1, skipped: 0, failed: 0 });
      assert.strictEqual(methodCalls(cli.calls, 'create_stream'), summary.counts.streams.created);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports failures from a partial run and keeps seeding the rest', async () => {
    const root = emptyRoot();
    try {
      const cli = fakeCli({ fail: ['create_stream'] });
      const summary = await seed({ config: cfg({ repoRoot: root }), runCli: cli.run });
      assert.strictEqual(summary.ok, false);
      assert.deepStrictEqual(summary.counts.streams, { created: 0, skipped: 0, failed: 2 });
      // Records after the failures were still created.
      assert.deepStrictEqual(summary.counts.dcas, { created: 1, skipped: 0, failed: 0 });
      assert.strictEqual(summary.errors.length, 2);
      assert.match(summary.errors[0].error, /create_stream failed/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('seed keeper coordinator (#709)', () => {
  it('registers the keeper once, and a repeat run skips it', async () => {
    const network = { registered: new Set() };
    const first = fakeCli({ network });
    const config = cfg({ coordinatorContractId: C('K') });
    const run1 = await seed({ config, runCli: first.run });
    assert.deepStrictEqual(run1.counts.coordinatorRegistrations, { created: 1, skipped: 0, failed: 0 });
    assert.strictEqual(run1.keeper, G('K'));
    assert.strictEqual(methodCalls(first.calls, 'register'), 1);

    const second = fakeCli({ network });
    const run2 = await seed({ config, runCli: second.run });
    assert.deepStrictEqual(run2.counts.coordinatorRegistrations, { created: 0, skipped: 1, failed: 0 });
    assert.strictEqual(methodCalls(second.calls, 'register'), 0);
    assert.strictEqual(network.registered.size, 1);
  });

  it('skips, without failing, when no coordinator is deployed', async () => {
    const root = emptyRoot();
    try {
      const cli = fakeCli();
      const summary = await seed({ config: cfg({ repoRoot: root }), runCli: cli.run });
      assert.strictEqual(summary.ok, true);
      assert.deepStrictEqual(summary.counts.coordinatorRegistrations, { created: 0, skipped: 1, failed: 0 });
      assert.match(summary.skipped[0].reason, /not deployed/);
      assert.strictEqual(summary.coordinatorContractId, null);
      assert.strictEqual(methodCalls(cli.calls, 'register'), 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('skips when asked to, even with a coordinator configured', async () => {
    const cli = fakeCli();
    const summary = await seed({ config: cfg({ coordinatorContractId: C('K'), skipCoordinator: true }), runCli: cli.run });
    assert.deepStrictEqual(summary.counts.coordinatorRegistrations, { created: 0, skipped: 1, failed: 0 });
    assert.match(summary.skipped[0].reason, /skip-coordinator/);
    assert.strictEqual(methodCalls(cli.calls, 'is_registered'), 0);
  });

  it('counts a failed registration as failed', async () => {
    const cli = fakeCli({ fail: ['register'] });
    const summary = await seed({ config: cfg({ coordinatorContractId: C('K') }), runCli: cli.run });
    assert.strictEqual(summary.ok, false);
    assert.deepStrictEqual(summary.counts.coordinatorRegistrations, { created: 0, skipped: 0, failed: 1 });
  });
});
