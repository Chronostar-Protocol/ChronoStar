import { describe, it, mock } from "node:test";
import assert from "node:assert";
import express from "express";
import request from "supertest";
import { createEventsRouter } from "./events.js";
import { genReqId } from "../middleware.js";

describe("genReqId", () => {
  it("reuses the X-Correlation-ID header when present", () => {
    const req = { headers: { "x-correlation-id": "corr-123" } };
    const res = {
      setHeader(name, value) {
        this.headers[name] = value;
      },
      headers: {},
    };

    const id = genReqId(req, res);

    assert.strictEqual(id, "corr-123");
    assert.strictEqual(res.headers["X-Correlation-ID"], "corr-123");
  });

  it("generates a unique ID when no correlation header is present", () => {
    const req = { headers: {} };
    const res = {
      setHeader(name, value) {
        this.headers[name] = value;
      },
      headers: {},
    };

    const first = genReqId(req, res);
    const second = genReqId(req, res);

    assert.ok(first);
    assert.ok(second);
    assert.notStrictEqual(first, second);
    assert.strictEqual(res.headers["X-Correlation-ID"], second);
  });
});

describe("GET /api/events", () => {
  it("returns upcoming events sorted by remaining ledgers", async () => {
    const client = {
      readContract: mock.fn(),
      scvU64: (v) => v,
    };

    client.readContract.mock.mockImplementation(async (id, method, args) => {
      if (method === "vault_count") return 1;
      if (method === "stream_count") return 0;
      if (method === "dca_count") return 0;
      if (method === "current_ledger") return 100;
      if (method === "get_vault") return { status: 0, release_ledger: 150 };
      return null;
    });

    const clients = {
      vault: { client, contractId: "C..." },
      stream: { client, contractId: "C..." },
      dca: { client, contractId: "C..." },
    };

    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const res = await request(app).get("/api/events?limit=10");
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    assert.strictEqual(res.body[0].remainingLedgers, 50);
  });

  it("rejects non-numeric limit with 400 (limit=abc)", async () => {
    const clients = {
      vault: { client: {}, contractId: "C..." },
      stream: { client: {}, contractId: "C..." },
      dca: { client: {}, contractId: "C..." },
    };

    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const res = await request(app).get("/api/events?limit=abc");
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.code, "INVALID_LIMIT");
    assert.ok(res.body.error);
  });

  it("rejects negative limit with 400 (limit=-1)", async () => {
    const clients = {
      vault: { client: {}, contractId: "C..." },
      stream: { client: {}, contractId: "C..." },
      dca: { client: {}, contractId: "C..." },
    };

    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const res = await request(app).get("/api/events?limit=-1");
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.code, "INVALID_LIMIT");
    assert.ok(res.body.error);
  });

  it("rejects zero limit with 400 (limit=0)", async () => {
    const clients = {
      vault: { client: {}, contractId: "C..." },
      stream: { client: {}, contractId: "C..." },
      dca: { client: {}, contractId: "C..." },
    };

    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const res = await request(app).get("/api/events?limit=0");
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.code, "INVALID_LIMIT");
    assert.ok(res.body.error);
  });

  it("clamps limit to 100 maximum (limit=1000)", async () => {
    const client = {
      readContract: mock.fn(),
      scvU64: (v) => v,
    };

    client.readContract.mock.mockImplementation(async (id, method, args) => {
      if (method === "vault_count") return 120;
      if (method === "stream_count") return 0;
      if (method === "dca_count") return 0;
      if (method === "current_ledger") return 100;
      if (method === "get_vault") return { status: 0, release_ledger: 150 };
      return null;
    });

    const clients = {
      vault: { client, contractId: "C..." },
      stream: { client, contractId: "C..." },
      dca: { client, contractId: "C..." },
    };

    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const res = await request(app).get("/api/events?limit=1000");
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 100);
  });

  it("pages with cursor offset across multiple pages", async () => {
    const client = { readContract: mock.fn(), scvU64: (v) => v };
    client.readContract.mock.mockImplementation(async (id, method, args) => {
      if (method === "vault_count") return 5;
      if (method === "stream_count") return 0;
      if (method === "dca_count") return 0;
      if (method === "current_ledger") return 100;
      if (method === "get_vault") return { status: 0, release_ledger: 100 + args[0] };
      return null;
    });
    const clients = {
      vault: { client, contractId: "C..." },
      stream: { client, contractId: "C..." },
      dca: { client, contractId: "C..." },
    };
    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const first = await request(app).get("/api/events?limit=2");
    assert.deepStrictEqual(first.body.map((e) => e.id), [1, 2]);
    const second = await request(app).get("/api/events?limit=2&cursor=2");
    assert.deepStrictEqual(second.body.map((e) => e.id), [3, 4]);
    const last = await request(app).get("/api/events?limit=2&cursor=4");
    assert.deepStrictEqual(last.body.map((e) => e.id), [5]);
    const exhausted = await request(app).get("/api/events?limit=2&cursor=5");
    assert.deepStrictEqual(exhausted.body, []);
  });

  it("rejects invalid cursor with 400", async () => {
    const clients = {
      vault: { client: {}, contractId: "C..." },
      stream: { client: {}, contractId: "C..." },
      dca: { client: {}, contractId: "C..." },
    };
    const app = express();
    app.use("/api/events", createEventsRouter(clients));

    const res = await request(app).get("/api/events?cursor=-1");
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.code, "INVALID_CURSOR");
  });

  it("logs with the correlation ID threaded from the request", async () => {
    const client = {
      readContract: mock.fn(async () => 0),
      scvU64: (v) => v,
    };

    const clients = {
      vault: { client, contractId: "C..." },
      stream: { client, contractId: "C..." },
      dca: { client, contractId: "C..." },
    };

    const info = mock.fn();
    const logger = { info };

    const app = express();
    app.use((req, _res, next) => {
      req.id = "corr-123";
      next();
    });
    app.use("/api/events", createEventsRouter(clients, logger));

    const res = await request(app).get("/api/events");
    assert.strictEqual(res.status, 200);
    assert.strictEqual(info.mock.callCount(), 1);
    assert.deepStrictEqual(info.mock.calls[0].arguments[0], { correlationId: "corr-123" });
  });
});
