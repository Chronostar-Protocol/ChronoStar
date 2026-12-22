import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import { createServer, healthReport } from './http.js';

describe('keeper health', () => {
  it('reports the observed stalled ledger and degrades health', async () => {
    const client = {
      ledgerStatus: () => ({
        status: 'stalled',
        stalled: true,
        observedLedger: 123,
        lastAdvancedAt: 1_000,
        stallDurationMs: 120_000,
        maxStallDurationMs: 120_000,
      }),
    };
    const server = createServer({}, client, 0);
    await new Promise((resolve) => server.once('listening', resolve));

    try {
      const response = await new Promise((resolve, reject) => {
        const request = get(`http://127.0.0.1:${server.address().port}/healthz`, (httpResponse) => {
          let body = '';
          httpResponse.setEncoding('utf8');
          httpResponse.on('data', (chunk) => { body += chunk; });
          httpResponse.on('end', () => resolve({ statusCode: httpResponse.statusCode, body: JSON.parse(body) }));
        });
        request.on('error', reject);
      });
      assert.equal(response.statusCode, 503);
      assert.equal(response.body.status, 'degraded');
      assert.equal(response.body.ledger, 123);
      assert.equal(response.body.ledgerStall.status, 'stalled');
      assert.equal(response.body.ledgerStall.stallDurationMs, 120_000);
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
describe('keeper health staleness threshold (#713)', () => {
  const okClient = { ledgerStatus: () => ({ status: 'ok', stalled: false, observedLedger: 9 }) };

  it('uses the configured threshold, not a fixed five minutes', () => {
    const now = 1_000_000;
    const watchers = { vault: { lastPoll: now - 60_000 } };
    // 60s since the last poll: fine with a 120s threshold, stale with 30s.
    assert.equal(healthReport(watchers, okClient, { now, staleThresholdMs: 120_000 }).status, 'ok');
    const stalled = healthReport(watchers, okClient, { now, staleThresholdMs: 30_000 });
    assert.equal(stalled.status, 'degraded');
    assert.deepEqual(stalled.staleWatcherNames, ['vault']);
  });

  it('is healthy at the boundary and stale one millisecond past it', () => {
    const now = 5_000_000;
    const threshold = 120_000;
    const atBoundary = healthReport({ dca: { lastPoll: now - threshold } }, okClient, { now, staleThresholdMs: threshold });
    assert.equal(atBoundary.status, 'ok');
    assert.equal(atBoundary.staleWatchers, 0);

    const pastBoundary = healthReport({ dca: { lastPoll: now - threshold - 1 } }, okClient, { now, staleThresholdMs: threshold });
    assert.equal(pastBoundary.status, 'degraded');
    assert.equal(pastBoundary.staleWatchers, 1);
  });

  it('defaults to MAX_LEDGER_STALL_MS and reports the threshold', async () => {
    const { config } = await import('./config.js');
    const report = healthReport({}, okClient);
    assert.equal(report.staleThresholdMs, config.maxLedgerStallMs);
  });

  it('exposes the threshold on /healthz', async () => {
    const server = createServer({ stream: { lastPoll: Date.now() } }, okClient, 0, { staleThresholdMs: 45_000 });
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const response = await new Promise((resolve, reject) => {
        const request = get(`http://127.0.0.1:${server.address().port}/healthz`, (httpResponse) => {
          let body = '';
          httpResponse.setEncoding('utf8');
          httpResponse.on('data', (chunk) => { body += chunk; });
          httpResponse.on('end', () => resolve({ statusCode: httpResponse.statusCode, body: JSON.parse(body) }));
        });
        request.on('error', reject);
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.staleThresholdMs, 45_000);
      assert.deepEqual(response.body.staleWatcherNames, []);
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
