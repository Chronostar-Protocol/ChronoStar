import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { createSchedulesRouter } from './schedules.js';
import { createStreamsRouter, createDCARouter } from './streams.js';
import { SorobanClient } from '../soroban-client.js';
import { createErrorHandler, notFoundHandler } from '../errors.js';

const address = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const contract = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const log = { warn() {}, error() {} };

function appFor(client) {
  const app = express();
  app.use('/api/schedules', createSchedulesRouter(client, contract));
  app.use('/api/streams', createStreamsRouter(client, contract));
  app.use('/api/dca', createDCARouter(client, contract));
  app.use(notFoundHandler);
  app.use(createErrorHandler(log));
  return app;
}

function stubClient(handlers = {}) {
  return {
    scvAddress: (value) => value,
    scvU64: (value) => value,
    scvU32: (value) => value,
    scvVecU64: (value) => value,
    async readContract(_id, method, args) {
      const handler = handlers[method];
      return typeof handler === 'function' ? handler(...args) : handler ?? null;
    },
  };
}

describe('address listing route contracts', () => {
  for (const [route, handlers, expected] of [
    ['schedules', { get_vaults_by_owner: [7], get_vaults_by_recipient: [7, 8], get_vault: (id) => ({ amount: id * 10, status: id === 7 ? 0 : 2 }) }, [{ id: 7, amount: 70, status: 0 }, { id: 8, amount: 80, status: 2 }]],
    ['streams', { get_streams_by_owner: [7], get_streams_by_recipient: [7, 8], get_stream: (id) => ({ status: id === 7 ? 0 : 3 }), get_claimables: [5, 0] }, [{ id: 7, status: 0, claimable_amount: '5' }, { id: 8, status: 3, claimable_amount: '0' }]],
    ['dca', { get_dcas_by_owner: [7, 8], get_dca: (id) => ({ total_budget: id * 10, status: id === 7 ? 0 : 1 }) }, [{ id: 7, total_budget: 70, status: 0 }, { id: 8, total_budget: 80, status: 1 }]],
  ]) {
    it(`returns the documented ${route} body, preserving statuses`, async () => {
      const response = await request(appFor(stubClient(handlers))).get(`/api/${route}/${address}`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, expected);
    });

    it(`returns an empty list for ${route} without records`, async () => {
      const response = await request(appFor(stubClient())).get(`/api/${route}/${address}`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, []);
    });
  }

  it('returns paginated DCA history and maps malformed and missing IDs', async () => {
    const app = appFor(stubClient({
      get_dcas_by_owner: [7],
      get_execution_history(id, start, limit) {
        assert.deepEqual([id, start, limit], [7, 2, 3]);
        return [{ index: 2, amount_in: 500 }];
      },
    }));
    const good = await request(app).get(`/api/dca/${address}/7/history?start=2&limit=3`);
    assert.equal(good.status, 200);
    assert.deepEqual(good.body, { dcaId: 7, start: 2, limit: 3, executions: [{ index: 2, amount_in: 500 }] });

    const malformed = await request(app).get(`/api/dca/${address}/not-a-number/history`);
    assert.equal(malformed.status, 400);
    assert.deepEqual(malformed.body, { code: 'INVALID_DCA_ID', error: 'Invalid DCA id. Must be a positive integer.' });

    const missing = await request(app).get(`/api/dca/${address}/8/history`);
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { code: 'DCA_NOT_FOUND', error: 'DCA policy not found.' });
  });
});

describe('address-route upstream error contract', () => {
  for (const [simulate, code, status] of [
    [async () => { throw Object.assign(new Error('internal endpoint'), { code: 'ETIMEDOUT' }); }, 'UPSTREAM_TIMEOUT', 503],
    [async () => { throw Object.assign(new Error('internal endpoint'), { response: { status: 503 } }); }, 'UPSTREAM_UNAVAILABLE', 503],
    [async () => ({}), 'UPSTREAM_INVALID_RESPONSE', 502],
    [async () => { throw new Error('internal endpoint'); }, 'INTERNAL_ERROR', 500],
  ]) {
    it(`responds with ${code} and does not reveal the raw diagnostic`, async () => {
      const client = new SorobanClient();
      client.server.simulateTransaction = simulate;
      const response = await request(appFor(client)).get(`/api/dca/${address}`);
      assert.equal(response.status, status);
      assert.equal(response.body.code, code);
      assert.equal(typeof response.body.error, 'string');
      assert.doesNotMatch(JSON.stringify(response.body), /internal endpoint/);
      assert.equal(response.headers['retry-after'], status === 500 ? undefined : '5');
    });
  }
});
