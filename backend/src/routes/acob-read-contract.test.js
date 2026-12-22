import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import request from 'supertest';
import { Keypair } from '@stellar/stellar-sdk';
import { createSchedulesRouter } from './schedules.js';
import { createStreamsRouter, createDCARouter } from './streams.js';
import { createEventsRouter } from './events.js';
import { createStatsRouter } from './stats.js';
import { createDocsRouter } from './docs.js';
import { normalizePublicBaseUrl } from '../config.js';

const address = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 11)).publicKey();
const clients = [
  ['schedules', createSchedulesRouter, 'get_vault', 'vault'],
  ['streams', createStreamsRouter, 'get_stream', 'stream'],
  ['dca', createDCARouter, 'get_dca', 'dca'],
];

for (const [name, makeRouter, detailMethod, kind] of clients) {
  test(name + ' keeps array responses, pages sorted unique IDs, and only fetches details for the page', async () => {
    const details = [];
    const client = {
      scvAddress: (x) => x, scvU64: (x) => x, scvVecU64: (x) => x,
      async readContract(_id, method, args) {
        if (method.endsWith('_by_owner')) return ['18446744073709551615', 2, 1, 2];
        if (method.endsWith('_by_recipient')) return [2, 1];
        if (method === 'get_claimables') return args[0].map(() => 1);
        if (method === detailMethod) {
          details.push(args[0]);
          return { fixture: kind };
        }
        throw new Error('Unexpected read method: ' + method);
      },
    };
    const app = express();
    app.use('/api/' + name, makeRouter(client, 'fixture-contract'));
    const url = '/api/' + name + '/' + address;
    const first = await request(app).get(url + '?limit=2').expect(200);
    assert.deepEqual(first.body.map((row) => row.id), [1, 2]);
    assert.deepEqual(details, [1, 2]);
    assert.equal(first.headers['x-next-cursor'], '2');
    assert.match(first.headers.link, /\?cursor=2&limit=2/);
    const second = await request(app).get(url + '?cursor=2&limit=2').expect(200);
    assert.deepEqual(second.body.map((row) => row.id), ['18446744073709551615']);
    assert.equal(second.headers['x-next-cursor'], undefined);
    const empty = await request(app).get(url + '?cursor=18446744073709551615').expect(200);
    assert.deepEqual(empty.body, []);
    for (const [query, code] of [
      ['limit=0', 'INVALID_LIMIT'], ['limit=1.5', 'INVALID_LIMIT'],
      ['limit=1&limit=2', 'INVALID_LIMIT'], ['cursor=18446744073709551616', 'INVALID_CURSOR'],
    ]) {
      const rejected = await request(app).get(url + '?' + query).expect(400);
      assert.equal(rejected.body.code, code);
    }
  });
}

test('events and stats retain existing payloads and describe the observed deployment', async () => {
  const sample = { networkPassphrase: 'Offline fixture Ω',
    getObservedLedger: async () => 404,
    readContract: async () => 0, scvU64: (x) => x };
  const runs = { vault: { client: sample, contractId: 'fixture-vault' } };
  const app = express();
  app.use('/api/events', createEventsRouter(runs));
  app.use('/api/stats', createStatsRouter(runs));
  for (const path of ['/api/events', '/api/events?limit=1', '/api/stats']) {
    const res = await request(app).get(path).expect(200);
    const metadata = JSON.parse(res.headers['x-chronostar-metadata']);
    assert.equal(metadata.observedLedger, 404);
    assert.equal(metadata.networkPassphrase, sample.networkPassphrase);
    assert.deepEqual(metadata.contractIds, { vault: 'fixture-vault' });
    assert.ok(Number.isFinite(Date.parse(metadata.generatedAt)));
    if (path === '/api/stats') assert.deepEqual(res.body.metadata, metadata);
    else assert.deepEqual(res.body, []);
  }
  const r = await request(app).get('/api/events?limit=1&limit=2').expect(400);
  assert.equal(r.body.code, 'INVALID_LIMIT');
  sample.getObservedLedger = async () => { throw new Error('offline fixture'); };
  const unavailable = await request(app).get('/api/stats').expect(200);
  assert.equal(unavailable.body.metadata.observedLedger, null);
});

test('OpenAPI serves the validated public URL and documents pagination and metadata', async () => {
  const app = express();
  app.use('/api', createDocsRouter(undefined, normalizePublicBaseUrl('https://API.example.test/v1//')));
  const r = await request(app).get('/api/openapi.json').expect(200);
  assert.equal(r.body.servers[0].url, 'https://api.example.test/v1');
  const endpoints = r.body.paths;
  assert.ok(endpoints['/api/events'].get.responses['200'].headers['X-ChronoStar-Metadata']);
  for (const route of ['/api/schedules/{address}', '/api/streams/{address}', '/api/dca/{address}']) {
    assert.ok(endpoints[route].get.responses['200'].headers['X-Next-Cursor']);
    assert.ok(endpoints[route].get.responses['400']);
  }
});
