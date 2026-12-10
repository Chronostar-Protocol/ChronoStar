import { describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { createIdleLogSampler } from './logger.js';
import { validateConfig } from './config.js';
import { VaultWatcher } from './watchers/vault-watcher.js';
import { StreamWatcher } from './watchers/stream-watcher.js';
import { DCAWatcher } from './watchers/dca-watcher.js';

function makeMockLogger() {
  const entries = [];
  const child = {
    info: mock.fn((...args) => entries.push({ level: 'info', args })),
    error: mock.fn((...args) => entries.push({ level: 'error', args })),
    debug: mock.fn((...args) => entries.push({ level: 'debug', args })),
  };
  return {
    entries,
    childLogger: child,
    child: mock.fn(() => child),
    info: mock.fn((...args) => entries.push({ level: 'info', args })),
    error: mock.fn((...args) => entries.push({ level: 'error', args })),
  };
}

function validBaseConfig(overrides = {}) {
  return {
    keeperSecret: 'SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    vaultContractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    streamContractId: '',
    dcaContractId: '',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    pollIntervalMs: 30000,
    maxLedgerStallMs: 120000,
    port: 3002,
    retryMaxAttempts: 5,
    retryBaseDelayMs: 1000,
    maxFeeStroops: 1000000,
    dailyFeeBudgetStroops: 50000000,
    journalMaxEntries: 500,
    idleLogSampleRate: 1,
    idleLogSummaryInterval: 100,
    ...overrides,
  };
}

describe('Idle poll log sampling (#540)', () => {
  it('validates IDLE_LOG_SAMPLE_RATE and IDLE_LOG_SUMMARY_INTERVAL in config', () => {
    assert.doesNotThrow(() => validateConfig(validBaseConfig({ idleLogSampleRate: 0, idleLogSummaryInterval: 10 })));
    assert.doesNotThrow(() => validateConfig(validBaseConfig({ idleLogSampleRate: 0.25, idleLogSummaryInterval: 1 })));
    assert.doesNotThrow(() => validateConfig(validBaseConfig({ idleLogSampleRate: 1 })));

    assert.throws(
      () => validateConfig(validBaseConfig({ idleLogSampleRate: -0.1 })),
      /IDLE_LOG_SAMPLE_RATE/,
    );
    assert.throws(
      () => validateConfig(validBaseConfig({ idleLogSampleRate: 1.5 })),
      /IDLE_LOG_SAMPLE_RATE/,
    );
    assert.throws(
      () => validateConfig(validBaseConfig({ idleLogSampleRate: Number.NaN })),
      /IDLE_LOG_SAMPLE_RATE/,
    );
    assert.throws(
      () => validateConfig(validBaseConfig({ idleLogSummaryInterval: 0 })),
      /IDLE_LOG_SUMMARY_INTERVAL/,
    );
    assert.throws(
      () => validateConfig(validBaseConfig({ idleLogSummaryInterval: 2.5 })),
      /IDLE_LOG_SUMMARY_INTERVAL/,
    );
  });

  it('suppresses all idle cycle logs at rate 0 and emits periodic suppressed-count summaries', () => {
    const sampler = createIdleLogSampler({
      watcherName: 'VaultWatcher',
      sampleRate: 0,
      summaryInterval: 5,
    });
    const log = makeMockLogger();

    assert.strictEqual(sampler.shouldLogCycleStart(), false);
    for (let i = 0; i < 5; i++) {
      const outcome = sampler.recordCycleOutcome(log.childLogger, { hadWork: false, hadError: false });
      assert.strictEqual(outcome.emitted, false);
      assert.strictEqual(outcome.suppressed, true);
    }

    assert.strictEqual(log.childLogger.info.mock.callCount(), 1);
    const [summaryMeta, summaryMsg] = log.childLogger.info.mock.calls[0].arguments;
    assert.strictEqual(summaryMeta.suppressedIdleCycles, 5);
    assert.strictEqual(summaryMeta.watcher, 'VaultWatcher');
    assert.match(summaryMsg, /suppressed repetitive idle poll cycles/);
    assert.strictEqual(sampler.getSuppressedCount(), 0);
  });

  it('logs every idle cycle at full sampling rate 1 with zero suppression', () => {
    const sampler = createIdleLogSampler({
      watcherName: 'StreamWatcher',
      sampleRate: 1,
      summaryInterval: 3,
    });
    const log = makeMockLogger();

    assert.strictEqual(sampler.shouldLogCycleStart(), true);
    for (let i = 0; i < 6; i++) {
      const outcome = sampler.recordCycleOutcome(log.childLogger, { hadWork: false, hadError: false });
      assert.strictEqual(outcome.emitted, true);
      assert.strictEqual(outcome.suppressed, false);
    }
    assert.strictEqual(sampler.getSuppressedCount(), 0);
    assert.strictEqual(log.childLogger.info.mock.callCount(), 0);
  });

  it('deterministically samples fractional rates and reports accurate suppressed counts', () => {
    const sampler = createIdleLogSampler({
      watcherName: 'DCAWatcher',
      sampleRate: 0.25,
      summaryInterval: 4,
    });
    const log = makeMockLogger();

    const emittedFlags = [];
    for (let i = 0; i < 8; i++) {
      emittedFlags.push(sampler.recordCycleOutcome(log.childLogger, {}).emitted);
    }
    // 0.25 rate emits every 4th cycle deterministically
    assert.deepStrictEqual(emittedFlags, [false, false, false, true, false, false, false, true]);

    const summaryCalls = log.childLogger.info.mock.calls.filter(
      (c) => c.arguments[0]?.suppressedIdleCycles !== undefined,
    );
    assert.strictEqual(summaryCalls.length, 2);
    assert.strictEqual(summaryCalls[0].arguments[0].suppressedIdleCycles, 3);
    assert.strictEqual(summaryCalls[1].arguments[0].suppressedIdleCycles, 3);
  });

  it('never drops action outcomes, failures, or coordination changes across watchers at rate 0', async () => {
    // 1) VaultWatcher: idle suppressed, then action + error retained
    const vaultLog = makeMockLogger();
    let vaultStep = 0;
    const vaultClient = {
      readContract: mock.fn(async () => {
        vaultStep += 1;
        if (vaultStep <= 2) return vaultStep === 1 ? 100 : 0; // idle cycle 1
        if (vaultStep <= 5) {
          if (vaultStep === 3) return 100;
          if (vaultStep === 4) return 1;
          return [{ status: ['Active'], release_ledger: 100 }];
        }
        throw new Error('rpc timeout');
      }),
      invokeContract: mock.fn(async () => ({ status: 'SUCCESS' })),
    };
    const vw = new VaultWatcher(vaultClient, 'C...', vaultLog, {
      idleLogSampleRate: 0,
      idleLogSummaryInterval: 10,
    });
    await vw.poll(); // idle
    assert.strictEqual(vaultLog.childLogger.info.mock.callCount(), 0);
    assert.strictEqual(vw.idleSampler.getSuppressedCount(), 1);

    await vw.poll(); // work
    assert.strictEqual(vaultLog.childLogger.info.mock.callCount(), 1);
    assert.strictEqual(vaultLog.childLogger.info.mock.calls[0].arguments[1], 'releasing vault');

    await vw.poll(); // error
    assert.strictEqual(vaultLog.childLogger.error.mock.callCount(), 1);
    assert.strictEqual(vaultLog.childLogger.error.mock.calls[0].arguments[0].err, 'rpc timeout');

    // 2) StreamWatcher: error retained at rate 0
    const streamLog = makeMockLogger();
    const sw = new StreamWatcher(
      { readContract: mock.fn(async () => { throw new Error('stream rpc down'); }), invokeContract: mock.fn() },
      'C...',
      streamLog,
      { idleLogSampleRate: 0, idleLogSummaryInterval: 5 },
    );
    await sw.poll();
    assert.strictEqual(streamLog.childLogger.error.mock.callCount(), 1);
    assert.strictEqual(sw.idleSampler.getSuppressedCount(), 0);

    // 3) DCAWatcher: coordination state change retained at rate 0
    const dcaLog = makeMockLogger();
    let dcaCall = 0;
    const dw = new DCAWatcher(
      {
        readContract: mock.fn(async () => {
          dcaCall += 1;
          if (dcaCall === 1) return 1;
          if (dcaCall === 2) return 200;
          return [{ status: ['Active'], next_execution_ledger: 100 }];
        }),
        invokeContract: mock.fn(async () => ({ status: 'SUCCESS' })),
      },
      'C...',
      dcaLog,
      { idleLogSampleRate: 0, idleLogSummaryInterval: 5 },
    );
    await dw.poll();
    assert.strictEqual(dcaLog.childLogger.info.mock.callCount(), 1);
    assert.strictEqual(dcaLog.childLogger.info.mock.calls[0].arguments[1], 'executing DCA swap');
  });
});
