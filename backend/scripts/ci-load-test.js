#!/usr/bin/env node

// Repeatable latency check for a locally booted API with mocked dependencies.
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

function numberBudget(env, name, fallback, max = Infinity) {
  const value = env[name] === undefined ? fallback : Number(env[name]);
  if (env[name]?.trim() === "" || !Number.isFinite(value) || value < 0 || value > max) {
    throw new Error(name + " must be a finite number between 0 and " + max);
  }
  return value;
}

function readBudgets(env) {
  return {
    p50: numberBudget(env, "BUDGET_P50_MS", 50),
    p95: numberBudget(env, "BUDGET_P95_MS", 150),
    p99: numberBudget(env, "BUDGET_P99_MS", 300),
    errorRate: numberBudget(env, "BUDGET_MAX_ERROR_RATE", 0.01, 1),
  };
}

function readBaseUrl(env) {
  const url = new URL(env.TEST_BASE_URL || ("http://127.0.0.1:" + (env.TEST_PORT || 3001)));
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username || url.password || url.pathname !== "/" || url.search || url.hash
  ) {
    throw new Error("TEST_BASE_URL must be a local loopback HTTP origin");
  }
  return url.origin;
}

function percentile(sorted, fraction) {
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

async function runScenario(name, count, concurrency, request) {
  const elapsed = [];
  let nextIndex = 0;
  let errors = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (nextIndex < count) {
      nextIndex++;
      const start = performance.now();
      try {
        await request();
      } catch {
        errors++;
      } finally {
        elapsed.push(performance.now() - start);
      }
    }
  }));
  elapsed.sort((a, b) => a - b);
  return {
    name, count, errors, errorRate: errors / count,
    p50: percentile(elapsed, 0.50),
    p95: percentile(elapsed, 0.95),
    p99: percentile(elapsed, 0.99),
  };
}

async function requestEndpoint(origin, pathname, stream = false) {
  const response = await fetch(origin + pathname, {
    redirect: "error",
    signal: AbortSignal.timeout(1500),
  });
  try {
    if (!response.ok) throw new Error("HTTP " + response.status);
    if (stream) {
      if (!response.headers.get("content-type")?.startsWith("text/event-stream")) {
        throw new Error("Expected an SSE response");
      }
    } else {
      await response.json();
    }
  } finally {
    // SSE measures connect + headers, never waits for a perpetual response.
    if (response.body && !response.bodyUsed) await response.body.cancel();
  }
}

export async function runLoadTests(env = process.env, log = console) {
  const origin = readBaseUrl(env);
  const budgets = readBudgets(env);
  log.log("Starting local API load test against " + origin);
  let failures = 0;
  for (const [pathname, count, concurrency, stream] of [
    ["/api/stats", 50, 10, false],
    ["/api/events", 30, 5, false],
    ["/api/stream", 20, 5, true],
  ]) {
    const result = await runScenario(pathname, count, concurrency, () =>
      requestEndpoint(origin, pathname, stream)
    );
    log.log("Result: " + JSON.stringify(result));
    for (const [name, budget] of Object.entries(budgets)) {
      if (result[name] > budget) {
        failures++;
        const unit = name === "errorRate" ? "" : "ms";
        log.error(pathname + ": budget " + name + " exceeded (" +
          result[name].toFixed(3) + unit + " > " + budget + unit + ")");
      }
    }
  }
  log.log(failures ? "Load test failed: " + failures + " budget violation(s)." : "All load budgets passed.");
  return failures ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runLoadTests();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Load test could not start");
    process.exitCode = 1;
  }
}
