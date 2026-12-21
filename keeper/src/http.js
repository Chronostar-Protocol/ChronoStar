import http from 'node:http';
import { config } from './config.js';
import { logger } from './logger.js';

/**
 * Builds the /healthz report. A watcher is stale once its last poll is older
 * than the configured ledger-stall threshold (MAX_LEDGER_STALL_MS), the same
 * value the client uses to decide the ledger has stalled (#713). The
 * effective threshold is included in the report so operators can see it.
 */
export function healthReport(
  watchers,
  client,
  { now = Date.now(), staleThresholdMs = config.maxLedgerStallMs } = {},
) {
  const stale = Object.entries(watchers)
    .filter(([name, w]) => !name.startsWith('__') && w?.lastPoll && now - w.lastPoll > staleThresholdMs)
    .map(([name]) => name);
  const ledgerStall = client?.ledgerStatus?.() ?? null;
  const feeBudget = client?.feeBudgetStatus?.() ?? null;
  const degraded =
    stale.length > 0 ||
    ledgerStall?.stalled === true ||
    ledgerStall?.status === 'transport_error' ||
    feeBudget?.exhausted === true;

  return {
    status: degraded ? 'degraded' : 'ok',
    ledger: ledgerStall?.observedLedger ?? watchers.__ledger ?? null,
    ledgerStall,
    feeBudget,
    staleWatchers: stale.length,
    staleWatcherNames: stale,
    staleThresholdMs,
  };
}

export function createServer(watchers, client, port = config.port, options = {}) {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');

    if (req.url === '/healthz') {
      const report = healthReport(watchers, client, options);
      res.writeHead(report.status === 'ok' ? 200 : 503);
      res.end(JSON.stringify(report));
      return;
    }

    if (req.url === '/metrics') {
      const metrics = {
        watchers: Object.fromEntries(
          Object.entries(watchers).map(([name, w]) => [
            name,
            { running: w.timer !== null },
          ]),
        ),
        ledgerStall: client?.ledgerStatus() ?? null,
        feeBudget: client?.feeBudgetStatus?.() ?? null,
        uptime: process.uptime(),
        memory: process.memoryUsage().rss,
      };
      res.writeHead(200);
      res.end(JSON.stringify(metrics));
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: 'not found' }));
  });

  server.listen(port, () => {
    logger.info({ port }, 'HTTP server listening');
  });

  return server;
}
