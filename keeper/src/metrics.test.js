import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { KeeperLatencyMetrics } from './metrics.js';
import { VaultWatcher } from './watchers/vault-watcher.js';
import { StreamWatcher } from './watchers/stream-watcher.js';
import { DCAWatcher } from './watchers/dca-watcher.js';

function makeSilentLogger() {
  const child = { info: mock.fn(), error: mock.fn(), debug: mock.fn() };
  return { child: mock.fn(() => child), info: mock.fn(), error: mock.fn() };
}

describe('Keeper action lateness and confirmation latency metrics (#536)', () => {
  it('separates on-time (0-ledger) and overdue ledger lateness from wall-clock queue and confirmation latency', async () => {
    const metrics = new KeeperLatencyMetrics();
    let clock = 1000;
    const now = () => clock;

    // On-time vault (due at ledger 100, discovered at ledger 100)
    let call = 0;
    const vaultClient = {
      readContract: mock.fn(async () => {
        call += 1;
        if (call === 1) return 100;
        if (call === 2) return 2;
        if (call === 3) return [{ status: ['Active'], release_ledger: 100 }];
        return [{ status: ['Active'], release_ledger: 88 }]; // 12 ledgers overdue
      }),
      invokeContract: mock.fn(async () => {
        clock += 320; // 320ms RPC confirmation latency
        return { status: 'SUCCESS', hash: 'abc' };
      }),
    };

    const watcher = new VaultWatcher(vaultClient, 'C...', makeSilentLogger(), { metrics, now });
    await watcher.poll();

    const snap = metrics.snapshot();
    // Ledger-based lateness
    const latenessSeries = snap.ledgerBased.discoveryLatenessLedgers.series;
    assert.strictEqual(latenessSeries.length, 1);
    assert.deepStrictEqual(latenessSeries[0].labels, { action_type: 'vault_release' });
    assert.strictEqual(latenessSeries[0].count, 2);
    assert.strictEqual(latenessSeries[0].sum, 12); // 0 + 12 ledgers
    assert.strictEqual(latenessSeries[0].buckets['0'], 1); // 1 on-time
    assert.strictEqual(latenessSeries[0].buckets['25'], 2); // both <= 25 ledgers

    // Wall-clock confirmation latency
    const confSeries = snap.wallClockMs.confirmationLatencyMs.series;
    assert.strictEqual(confSeries.length, 1);
    assert.deepStrictEqual(confSeries[0].labels, { action_type: 'vault_release', outcome: 'success' });
    assert.strictEqual(confSeries[0].count, 2);
    assert.strictEqual(confSeries[0].sum, 640); // 320ms + 320ms
    assert.strictEqual(confSeries[0].buckets['500'], 2);
  });

  it('records failed and unresolved terminal outcomes separately with bounded labels', async () => {
    const metrics = new KeeperLatencyMetrics();
    let clock = 5000;
    const now = () => clock;

    // 1) StreamWatcher -> unresolved (PENDING)
    let streamCall = 0;
    const streamClient = {
      readContract: mock.fn(async () => {
        streamCall += 1;
        if (streamCall === 1) return 1;
        if (streamCall === 2) return 205;
        return [{ status: ['Active'], end_ledger: 200, grace_period_ledgers: 0 }];
      }),
      invokeContract: mock.fn(async () => {
        clock += 1200;
        return { status: 'PENDING', hash: 'pending-hash' };
      }),
    };
    const sw = new StreamWatcher(streamClient, 'C...', makeSilentLogger(), { metrics, now });
    await sw.poll();

    // 2) DCAWatcher -> failed (throws RPC error)
    let dcaCall = 0;
    const dcaClient = {
      readContract: mock.fn(async () => {
        dcaCall += 1;
        if (dcaCall === 1) return 1;
        if (dcaCall === 2) return 310;
        return [{ status: ['Active'], next_execution_ledger: 300 }];
      }),
      invokeContract: mock.fn(async () => {
        clock += 450;
        throw new Error('simulation failed');
      }),
    };
    const dw = new DCAWatcher(dcaClient, 'C...', makeSilentLogger(), { metrics, now });
    await dw.poll();

    const confSeries = metrics.snapshot().wallClockMs.confirmationLatencyMs.series;
    const unresolved = confSeries.find(
      (s) => s.labels.action_type === 'stream_tick' && s.labels.outcome === 'unresolved',
    );
    const failed = confSeries.find(
      (s) => s.labels.action_type === 'dca_swap' && s.labels.outcome === 'failed',
    );
    assert.ok(unresolved, 'expected unresolved stream_tick observation');
    assert.strictEqual(unresolved.count, 1);
    assert.strictEqual(unresolved.sum, 1200);

    assert.ok(failed, 'expected failed dca_swap observation');
    assert.strictEqual(failed.count, 1);
    assert.strictEqual(failed.sum, 450);

    // Verify bounded cardinality: no schedule/vault/stream/dca IDs in Prometheus output
    const prom = metrics.toPrometheus();
    assert.match(prom, /# TYPE keeper_action_discovery_lateness_ledgers histogram/);
    assert.match(prom, /# TYPE keeper_action_queue_delay_ms histogram/);
    assert.match(prom, /# TYPE keeper_action_confirmation_latency_ms histogram/);
    assert.ok(!prom.includes('vaultId'));
    assert.ok(!prom.includes('streamId'));
    assert.ok(!prom.includes('dcaId'));
  });
});
