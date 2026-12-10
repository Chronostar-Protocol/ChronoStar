import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createAdmissionController } from './admission-control.js';
import { ErrorCode } from './errors.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('Admission control for expensive API requests (#527)', () => {
  const servers = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      await new Promise((resolve) => s.close(() => resolve()));
    }
  });

  async function listen(app) {
    const server = http.createServer(app);
    servers.push(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    return `http://127.0.0.1:${port}`;
  }

  it('caps active expensive requests, queues up to limit, returns 503+Retry-After on overflow, and keeps /healthz responsive', async () => {
    const admission = createAdmissionController({
      maxConcurrent: 1,
      maxQueueLength: 1,
      retryAfterSeconds: 7,
    });

    const gate1 = deferred();
    const gate2 = deferred();
    let calls = 0;

    const app = express();
    app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
    app.get('/api/stats', admission, async (_req, res) => {
      calls += 1;
      const myCall = calls;
      if (myCall === 1) await gate1.promise;
      if (myCall === 2) await gate2.promise;
      res.json({ call: myCall });
    });

    const baseUrl = await listen(app);

    const p1 = fetch(`${baseUrl}/api/stats`);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(admission.stats().active, 1);

    const p2 = fetch(`${baseUrl}/api/stats`);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(admission.stats().queued, 1);

    // 3rd request overflows queue -> 503 with Retry-After
    const res3 = await fetch(`${baseUrl}/api/stats`);
    assert.equal(res3.status, 503);
    assert.equal(res3.headers.get('retry-after'), '7');
    const body3 = await res3.json();
    assert.equal(body3.code, ErrorCode.SERVICE_OVERLOADED);
    assert.equal(body3.retryAfterSeconds, 7);

    // Lightweight /healthz remains immediately responsive while expensive endpoints are saturated
    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok' });

    gate1.resolve();
    const res1 = await p1;
    assert.equal(res1.status, 200);
    assert.deepEqual(await res1.json(), { call: 1 });

    gate2.resolve();
    const res2 = await p2;
    assert.equal(res2.status, 200);
    assert.deepEqual(await res2.json(), { call: 2 });

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(admission.stats().active, 0);
    assert.equal(admission.stats().queued, 0);
  });

  it('removes disconnected queued requests without executing downstream work and cleans up on handler error', async () => {
    const admission = createAdmissionController({
      maxConcurrent: 1,
      maxQueueLength: 2,
      retryAfterSeconds: 5,
    });

    const gate = deferred();
    let handlerHits = 0;

    const app = express();
    app.get('/api/events', admission, async (req, res, next) => {
      handlerHits += 1;
      if (req.query.fail === '1') {
        return next(new Error('boom'));
      }
      await gate.promise;
      res.json({ ok: true });
    });
    app.use((err, _req, res, _next) => {
      res.status(500).json({ error: err.message });
    });

    const baseUrl = await listen(app);

    const p1 = fetch(`${baseUrl}/api/events`);
    await new Promise((r) => setTimeout(r, 30));

    const ac = new AbortController();
    const pDisconnected = fetch(`${baseUrl}/api/events`, { signal: ac.signal }).catch(() => null);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(admission.stats().queued, 1);

    // Client disconnects while queued
    ac.abort();
    await pDisconnected;
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(admission.stats().queued, 0, 'disconnected queued request must be removed');

    gate.resolve();
    await p1;
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(handlerHits, 1, 'disconnected queued request must never run downstream handler');
    assert.equal(admission.stats().active, 0);

    // Verify cleanup after handler error
    const errRes = await fetch(`${baseUrl}/api/events?fail=1`);
    assert.equal(errRes.status, 500);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(admission.stats().active, 0, 'slot must be released after handler failure');
  });
});
