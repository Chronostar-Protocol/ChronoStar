import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Account, Keypair, xdr } from '@stellar/stellar-sdk';
import { RpcFaultHarness, callLocalRpc } from './rpc-fault-harness.js';
import { SorobanClient } from './soroban-client.js';
import { config } from './config.js';
import { TransactionJournal } from './journal.js';
import { FeeBudgetController } from './fee-budget.js';
import { VaultWatcher } from './watchers/vault-watcher.js';

const TEST_CONTRACT = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const silentLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  fatal: () => {},
  child() {
    return this;
  },
};

describe('Deterministic RPC fault-injection scenarios (#538)', () => {
  const harnesses = [];
  const tempDirs = [];
  const origRetryMax = config.retryMaxAttempts;
  const origRetryBase = config.retryBaseDelayMs;

  afterEach(async () => {
    config.retryMaxAttempts = origRetryMax;
    config.retryBaseDelayMs = origRetryBase;
    while (harnesses.length > 0) {
      const h = harnesses.pop();
      await h.close();
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
    }
  });

  function makeHarness(script) {
    const h = new RpcFaultHarness(script);
    harnesses.push(h);
    return h;
  }

  function makeClientWithLocalRpc(url) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chronostar-fault-'));
    tempDirs.push(dir);
    const kp = Keypair.random();
    const journal = new TransactionJournal({
      journalPath: path.join(dir, 'journal.json'),
      maxEntries: 100,
    });
    const feeBudget = new FeeBudgetController({
      statePath: path.join(dir, 'fees.json'),
      maxFeeStroops: 1_000_000,
      dailyBudgetStroops: 50_000_000,
    });
    const client = new SorobanClient({ feeBudget, journal });
    client.sourceKeypair = kp;
    client.sourceAccount = new Account(kp.publicKey(), '100');
    client.server = {
      getNetwork: () => callLocalRpc(url, 'getNetwork', {}, 180),
      getAccount: () => Promise.resolve(new Account(kp.publicKey(), '100')),
      simulateTransaction: () => callLocalRpc(url, 'simulateTransaction', {}, 500),
      sendTransaction: () => callLocalRpc(url, 'sendTransaction', {}, 500),
      getTransaction: (hash) => callLocalRpc(url, 'getTransaction', { hash }, 500),
    };
    return { client, journal, feeBudget };
  }

  it('recovers deterministically from HTTP 429 throttling and truncated responses on reads', async () => {
    config.retryMaxAttempts = 4;
    config.retryBaseDelayMs = 1;

    const harness = makeHarness([
      { method: 'getNetwork', type: 'http_429', retryAfter: 1 },
      { method: 'getNetwork', type: 'truncated' },
      {
        method: 'getNetwork',
        type: 'ok',
        result: {
          passphrase: config.networkPassphrase,
          protocolVersion: 22,
        },
      },
    ]);
    const url = await harness.start();
    assert.ok(url.startsWith('http://127.0.0.1:'), 'must only bind to local loopback');

    const { client } = makeClientWithLocalRpc(url);
    const net = await client.verifyNetworkIdentity();

    assert.equal(net.passphrase, config.networkPassphrase);
    assert.equal(client.networkVerified, true);
    assert.equal(harness.requests.length, 3);
    assert.deepEqual(
      harness.requests.map((r) => r.method),
      ['getNetwork', 'getNetwork', 'getNetwork'],
    );
  });

  it('bounds retry attempts on persistent timeouts and cleans up harness timers/sockets', async () => {
    config.retryMaxAttempts = 3;
    config.retryBaseDelayMs = 1;

    const harness = makeHarness([
      { method: 'getNetwork', type: 'timeout', delayMs: 250 },
      { method: 'getNetwork', type: 'timeout', delayMs: 250 },
      { method: 'getNetwork', type: 'timeout', delayMs: 250 },
    ]);
    const url = await harness.start();
    const { client } = makeClientWithLocalRpc(url);

    await assert.rejects(() => client.verifyNetworkIdentity());
    assert.equal(harness.requests.length, 3, 'attempts must be bounded by retryMaxAttempts');
    assert.equal(client.networkVerified, false);

    await harness.close();
    assert.equal(harness.pendingTimerCount(), 0, 'all harness timers must be cleaned up');
    assert.equal(harness.activeSocketCount(), 0, 'all harness sockets must be closed');
  });

  it('leaves transaction unresolved (never falsely confirmed) on ambiguous post-submit fault', async () => {
    config.retryMaxAttempts = 1;
    config.retryBaseDelayMs = 1;

    const harness = makeHarness([
      {
        method: 'sendTransaction',
        type: 'ok',
        result: { status: 'PENDING', hash: 'ambiguous-tx-hash-001' },
      },
      {
        method: 'getTransaction',
        type: 'connection_reset',
      },
    ]);
    const url = await harness.start();
    const { client, journal } = makeClientWithLocalRpc(url);

    client._buildTx = () => ({ fake: true });
    client._simulateTransaction = async () => ({
      latestLedger: 1200,
      result: { retval: xdr.ScVal.scvVoid() },
      transactionData: 'mock',
    });
    client._assemble = () => ({
      fee: '1000',
      sign: () => {},
    });

    await assert.rejects(() => client.invokeContract(TEST_CONTRACT, 'release', []));

    const entries = journal.list ? journal.list() : Object.values(journal.entries || {});
    const entry = entries.find((e) => e.txHash === 'ambiguous-tx-hash-001');
    assert.ok(entry, 'submitted transaction must be recorded in journal');
    assert.equal(entry.status, 'PENDING', 'ambiguous outcome must remain unresolved, not SUCCESS');
    assert.equal(harness.requests.length, 2);
  });

  it('replay of identical fault script produces identical request traces and watcher resilience', async () => {
    const script = [
      { method: 'simulateTransaction', type: 'http_429', retryAfter: 1 },
      { method: 'simulateTransaction', type: 'truncated' },
    ];

    const traces = [];
    for (let run = 0; run < 2; run++) {
      const harness = makeHarness(script);
      const url = await harness.start();
      const { client } = makeClientWithLocalRpc(url);
      client._buildTx = () => ({ fake: true });

      const watcher = new VaultWatcher(client, TEST_CONTRACT, silentLogger);
      await watcher.poll();
      await watcher.poll();
      watcher.stop();

      traces.push(harness.requests.map((r) => `${r.index}:${r.method}`));
      await harness.close();
      assert.equal(harness.pendingTimerCount(), 0);
      assert.equal(harness.activeSocketCount(), 0);
    }

    assert.deepEqual(traces[0], traces[1], 'replayed fault runs must be deterministic');
    assert.equal(traces[0].length, 2);
  });
});
