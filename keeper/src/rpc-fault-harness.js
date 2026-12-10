import { Buffer } from 'node:buffer';
import http from 'node:http';

/**
 * Deterministic local JSON-RPC fault-injection server for keeper integration tests (#538).
 *
 * Binds strictly to 127.0.0.1 on an ephemeral port so fault scenarios never touch
 * public RPC endpoints. Fault scripts are indexed deterministically by request
 * sequence and method name, making runs 100% replayable.
 */
export class RpcFaultHarness {
  constructor(script = []) {
    this.script = Array.isArray(script) ? script.map((step) => ({ ...step })) : [];
    this.server = null;
    this.url = null;
    this.requests = [];
    this.activeSockets = new Set();
    this.activeTimers = new Set();
    this._cursor = 0;
  }

  /** Starts the local HTTP JSON-RPC server on 127.0.0.1:0. */
  async start() {
    if (this.server) return this.url;

    this.server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try {
          parsed = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          parsed = null;
        }

        const method = parsed?.method || 'unknown';
        const id = parsed?.id ?? 1;
        const callIndex = this.requests.length;
        this.requests.push({
          index: callIndex,
          method,
          id,
          params: parsed?.params ?? null,
        });

        const step = this._nextStep(method);
        this._executeStep(step, { id, method, req, res });
      });
    });

    this.server.on('connection', (socket) => {
      this.activeSockets.add(socket);
      socket.on('close', () => this.activeSockets.delete(socket));
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server.address();
        this.url = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    return this.url;
  }

  _nextStep(method) {
    if (this._cursor < this.script.length) {
      const candidate = this.script[this._cursor];
      if (!candidate.method || candidate.method === method) {
        this._cursor += 1;
        return candidate;
      }
    }
    const matchedIdx = this.script.findIndex(
      (s, idx) => idx >= this._cursor && s.method === method && !s._used,
    );
    if (matchedIdx !== -1) {
      this.script[matchedIdx]._used = true;
      return this.script[matchedIdx];
    }
    return { type: 'jsonrpc_error', code: -32000, message: `unscripted method: ${method}` };
  }

  _schedule(fn, delayMs) {
    const timer = setTimeout(() => {
      this.activeTimers.delete(timer);
      fn();
    }, delayMs);
    this.activeTimers.add(timer);
    return timer;
  }

  _executeStep(step, { id, res }) {
    const type = step.type || 'ok';

    if (type === 'ok') {
      const payload = JSON.stringify({ jsonrpc: '2.0', id, result: step.result ?? {} });
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end(payload);
      return;
    }

    if (type === 'http_429') {
      const retryAfter = String(step.retryAfter ?? 1);
      res.writeHead(429, {
        'content-type': 'application/json', connection: 'close',
        'retry-after': retryAfter,
      });
      res.end(JSON.stringify({ error: 'Too Many Requests', retryAfter }));
      return;
    }

    if (type === 'http_503') {
      res.writeHead(503, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify({ error: 'Service Unavailable' }));
      return;
    }

    if (type === 'truncated') {
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.write('{"jsonrpc":"2.0","id":1,"result":{"latestLedg');
      res.socket?.destroy();
      return;
    }

    if (type === 'connection_reset') {
      res.socket?.destroy(new Error('ECONNRESET'));
      return;
    }

    if (type === 'timeout') {
      const delayMs = Number.isFinite(step.delayMs) ? step.delayMs : 150;
      this._schedule(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.socket?.destroy();
        }
      }, delayMs);
      return;
    }

    if (type === 'jsonrpc_error') {
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id,
        error: {
          code: step.code ?? -32603,
          message: step.message ?? 'Internal RPC error',
        },
      });
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end(payload);
      return;
    }

    res.writeHead(500, { 'content-type': 'application/json', connection: 'close' });
    res.end(JSON.stringify({ error: `unknown fault type: ${type}` }));
  }

  /** Number of pending timers still tracked by the harness. */
  pendingTimerCount() {
    return this.activeTimers.size;
  }

  /** Number of open TCP sockets still tracked by the harness. */
  activeSocketCount() {
    return this.activeSockets.size;
  }

  /** Stops the local server and cleans up all pending timers and sockets. */
  async close() {
    for (const timer of this.activeTimers) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();

    for (const socket of this.activeSockets) {
      socket.destroy();
    }
    this.activeSockets.clear();

    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    await new Promise((resolve) => srv.close(() => resolve()));
  }
}

/**
 * Helper to issue a single JSON-RPC POST request with an explicit AbortController
 * timeout so fault-injection tests never hang on stalled connections.
 */
export async function callLocalRpc(url, method, params = {}, timeoutMs = 100) {
  const controller = new globalThis.AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await globalThis.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const err = new Error(`HTTP ${response.status}`);
      err.status = response.status;
      err.retryAfter = response.headers.get('retry-after');
      throw err;
    }
    const text = await response.text();
    const parsed = JSON.parse(text);
    if (parsed.error) {
      const err = new Error(parsed.error.message || 'RPC error');
      err.code = parsed.error.code;
      throw err;
    }
    return parsed.result;
  } finally {
    clearTimeout(timer);
  }
}
