import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./ci-load-test.js", import.meta.url));
const laxBudgets = {
  BUDGET_P50_MS: "1000",
  BUDGET_P95_MS: "1000",
  BUDGET_P99_MS: "1000",
  BUDGET_MAX_ERROR_RATE: "0",
};

async function exercise(env, route) {
  const server = http.createServer(route ?? ((_req, res) => res.end()));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const child = spawn(process.execPath, [script], {
      env: {
        ...process.env,
        TEST_BASE_URL: "http://127.0.0.1:" + server.address().port,
        ...laxBudgets,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => { output += chunk; });
    }
    const [code] = await once(child, "close");
    return { code, output };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

function reply(req, res, badSse = false) {
  if (req.url === "/api/stream") {
    res.writeHead(badSse ? 503 : 200, { "Content-Type": "text/event-stream" });
    res.write("event: ready\ndata: {}\n\n");
  } else {
    res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
  }
}

test("CLI returns zero for local requests within all budgets, including an open SSE stream", async () => {
  const { code, output } = await exercise({}, reply);
  assert.equal(code, 0, output);
  assert.match(output, /All load budgets passed/);
});

test("CLI treats SSE 503 as an error and names the breached error budget", async () => {
  const { code, output } = await exercise({}, (req, res) => reply(req, res, true));
  assert.equal(code, 1, output);
  assert.match(output, /\/api\/stream: budget errorRate exceeded/);
});

test("CLI returns nonzero and reports each breached latency budget", async () => {
  const { code, output } = await exercise(
    { BUDGET_P50_MS: "0", BUDGET_P95_MS: "0", BUDGET_P99_MS: "0" }, reply
  );
  assert.equal(code, 1, output);
  for (const budget of ["p50", "p95", "p99"]) {
    assert.match(output, new RegExp("budget " + budget + " exceeded"));
  }
});

test("CLI rejects invalid budgets before making any HTTP requests", async () => {
  let count = 0;
  const { code, output } = await exercise({ BUDGET_MAX_ERROR_RATE: "1.5" }, (_req, res) => {
    count++; res.end();
  });
  assert.equal(code, 1, output);
  assert.equal(count, 0);
  assert.match(output, /BUDGET_MAX_ERROR_RATE must be a finite number/);
});
