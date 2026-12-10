import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createStatsRouter } from './stats.js';
import { createEventsRouter } from './events.js';
import { createSchedulesRouter } from './schedules.js';
import { createStreamsRouter, createDCARouter } from './streams.js';

describe('HEAD requests avoid full contract scans and event-store appends (#532)', () => {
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

  it('returns 200 with metadata headers, empty body, zero RPC calls, and zero store writes across expensive endpoints', async () => {
    let readContractCalls = 0;
    let storeAppendCalls = 0;

    const spyClient = {
      async readContract() {
        readContractCalls += 1;
        return 0;
      },
      scvU64: (v) => v,
      scvAddress: (v) => v,
    };

    const clients = {
      vault: { client: spyClient, contractId: 'CVAULT' },
      stream: { client: spyClient, contractId: 'CSTREAM' },
      dca: { client: spyClient, contractId: 'CDCA' },
    };

    const spyStore = {
      async append() {
        storeAppendCalls += 1;
      },
    };

    const app = express();
    app.use('/api/stats', createStatsRouter(clients));
    app.use('/api/events', createEventsRouter(clients, null, spyStore));
    app.use('/api/schedules', createSchedulesRouter(spyClient, 'CVAULT'));
    app.use('/api/streams', createStreamsRouter(spyClient, 'CSTREAM'));
    app.use('/api/dca', createDCARouter(spyClient, 'CDCA'));

    const baseUrl = await listen(app);
    const paths = [
      '/api/stats',
      '/api/events',
      '/api/schedules',
      '/api/streams',
      '/api/dca',
    ];

    for (const routePath of paths) {
      const res = await fetch(`${baseUrl}${routePath}`, { method: 'HEAD' });
      assert.equal(res.status, 200, `HEAD ${routePath} should return 200`);
      assert.equal(res.headers.get('x-head-metadata-only'), 'true');
      assert.match(res.headers.get('content-type') || '', /application\/json/);
      assert.equal(res.headers.get('content-length'), null, 'must not fabricate Content-Length');
      const body = await res.text();
      assert.equal(body, '', `HEAD ${routePath} must send no body`);
    }

    assert.equal(readContractCalls, 0, 'HEAD must not trigger any Soroban RPC scan');
    assert.equal(storeAppendCalls, 0, 'HEAD must not append to event store');

    // Sanity check: GET /api/stats still works and performs normal contract reads
    const getRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(getRes.status, 200);
    assert.ok(readContractCalls > 0, 'GET /api/stats should still query contracts');
  });
});
