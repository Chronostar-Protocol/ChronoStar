import express from 'express';
import cors from 'cors';
import pinoHttp from 'pino-http';
import { logger } from './logger.js';
import { genReqId, globalLimiter } from './middleware.js';
import { ErrorCode, createErrorHandler, notFoundHandler } from './errors.js';
import { createSchedulesRouter } from './routes/schedules.js';
import { createStreamsRouter, createDCARouter } from './routes/streams.js';
import { createEventsRouter } from './routes/events.js';
import { createStatsRouter } from './routes/stats.js';
import { createDocsRouter } from './routes/docs.js';
import { createLiveStreamRouter } from './routes/live-stream.js';
import { createEventStore } from './store.js';
import { config } from './config.js';

/**
 * @param {object} [options]
 * @param {string[]} [options.configProblems] Configuration problems found at startup; when
 *   non-empty, `/healthz` reports 503 instead of a healthy status.
 */
export function createApp(clients, log = logger, store = createEventStore(), options = {}) {
  const configProblems = options.configProblems ?? [];
  const app = express();

  app.set('trust proxy', config.trustProxy);

  app.use(pinoHttp({ logger: log, genReqId }));
  app.use(cors());

  function sendConfigUnavailable(res) {
    return res.status(503).set('Cache-Control', 'no-store').json({
      status: 'error',
      code: ErrorCode.INVALID_CONFIG,
      problems: configProblems,
    });
  }

  app.get('/healthz', (_req, res) => {
    if (configProblems.length > 0) return sendConfigUnavailable(res);
    return res.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });

  if (configProblems.length > 0) {
    // Serve diagnostics but do not mount routes that depend on broken config.
    app.use('/api', (_req, res) => sendConfigUnavailable(res));
  } else {
    app.use(globalLimiter);
    app.use(express.json());

    app.use('/api', createDocsRouter(undefined, config.publicBaseUrl));
    app.use('/api/stream', createLiveStreamRouter(clients, log));
    app.use('/api/schedules', createSchedulesRouter(clients.vault.client, clients.vault.contractId));
    app.use('/api/streams', createStreamsRouter(clients.stream.client, clients.stream.contractId));
    app.use('/api/dca', createDCARouter(clients.dca.client, clients.dca.contractId));
    app.use('/api/events', createEventsRouter(clients, log, store));
    app.use('/api/stats', createStatsRouter(clients));
  }

  app.use(notFoundHandler);

  app.use(createErrorHandler(log));

  return app;
}
