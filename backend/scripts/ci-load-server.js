#!/usr/bin/env node

// Serve the real Express routes against deterministic, in-memory dependencies.
import pino from "pino";
import { createApp } from "../src/app.js";
import { createEventStore } from "../src/store.js";

const entry = {
  status: 0,
  release_ledger: 245,
  end_ledger: 245,
  next_execution_ledger: 245,
};
const calls = new Map([
  ["vault_count", 1], ["stream_count", 1], ["dca_count", 1],
  ["get_vault", entry], ["get_stream", entry], ["get_dca", entry],
  ["current_ledger", 240],
]);
const client = {
  scvU64: (value) => value,
  async readContract(_contractId, method) {
    if (!calls.has(method)) throw new Error("Missing load-test fixture: " + method);
    return calls.get(method);
  },
};
const clients = Object.fromEntries(["vault", "stream", "dca"].map((name) => [
  name, { client, contractId: "fixture-" + name },
]));
const app = createApp(clients, pino({ level: "silent" }), createEventStore("memory"));
const port = Number(process.env.TEST_PORT || 3001);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid test port");
const server = app.listen(port, "127.0.0.1");
process.once("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
});
