import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  RpcResponseTooLargeError,
  createBoundedFetch,
  readBoundedResponseBuffer,
} from './soroban-client.js';
import { ErrorCode } from './errors.js';
import { getConfigProblems } from './config.js';

describe('Bounded Soroban RPC response payload sizes (#528)', () => {
  const servers = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      await new Promise((resolve) => s.close(() => resolve()));
    }
  });

  async function startServer(handler) {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    return `http://127.0.0.1:${port}`;
  }

  it('allows payload at exact byte boundary and rejects limit + 1', async () => {
    const exactBody = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { ok: true } });
    const limit = Buffer.byteLength(exactBody, 'utf8');

    const url = await startServer((req, res) => {
      if (req.url === '/exact') {
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(limit) });
        res.end(exactBody);
      } else {
        const overBody = `${exactBody} `;
        res.writeHead(200, {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(overBody, 'utf8')),
        });
        res.end(overBody);
      }
    });

    const boundedFetch = createBoundedFetch(limit);
    const okRes = await boundedFetch(`${url}/exact`);
    assert.equal(await okRes.text(), exactBody);

    await assert.rejects(
      () => boundedFetch(`${url}/over`),
      (err) => {
        assert.ok(err instanceof RpcResponseTooLargeError);
        assert.equal(err.code, ErrorCode.UPSTREAM_RESPONSE_TOO_LARGE);
        assert.equal(err.statusCode, 502);
        assert.equal(err.limitBytes, limit);
        return true;
      },
    );
  });

  it('stops oversized chunked responses before full buffering and cleans up stream', async () => {
    let cancelled = false;
    let chunksPulled = 0;

    const stream = new ReadableStream({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(64).fill(97));
      },
      cancel() {
        cancelled = true;
      },
    });

    const fakeResponse = new Response(stream, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

    const abortController = new AbortController();
    await assert.rejects(
      () => readBoundedResponseBuffer(fakeResponse, 100, abortController),
      (err) => err instanceof RpcResponseTooLargeError && err.code === ErrorCode.UPSTREAM_RESPONSE_TOO_LARGE,
    );

    assert.equal(cancelled, true, 'oversized stream must be cancelled immediately');
    assert.equal(abortController.signal.aborted, true, 'abort controller must be triggered on overflow');
    assert.ok(chunksPulled <= 3, `expected early stop, pulled ${chunksPulled} chunks`);
  });

  it('distinguishes size-limit violations from malformed JSON responses', async () => {
    const url = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{not-valid-json');
    });

    const boundedFetch = createBoundedFetch(1024);
    const res = await boundedFetch(url);
    await assert.rejects(
      () => res.json(),
      (err) => !(err instanceof RpcResponseTooLargeError) && err instanceof SyntaxError,
    );
  });

  it('validates MAX_RPC_RESPONSE_BYTES in backend config', () => {
    const valid = getConfigProblems({
      vaultContractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      streamContractId: '',
      dcaContractId: '',
      rpcUrl: 'https://soroban-testnet.stellar.org',
      networkPassphrase: 'Test SDF Network ; September 2015',
      port: 3001,
      maxSseConnections: 100,
      maxSsePerIp: 10,
      maxRpcResponseBytes: 1024,
    });
    assert.deepEqual(valid, []);

    const invalid = getConfigProblems({
      vaultContractId: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      streamContractId: '',
      dcaContractId: '',
      rpcUrl: 'https://soroban-testnet.stellar.org',
      networkPassphrase: 'Test SDF Network ; September 2015',
      port: 3001,
      maxSseConnections: 100,
      maxSsePerIp: 10,
      maxRpcResponseBytes: 0,
    });
    assert.ok(invalid.some((p) => p.includes('MAX_RPC_RESPONSE_BYTES')));
  });
});
