import { ErrorCode } from './errors.js';

/**
 * Global concurrency admission controller with a bounded wait queue for
 * expensive API endpoints (/api/stats, /api/events, /api/schedules, /api/streams, /api/dca) (#527).
 *
 * - Caps active in-flight expensive requests globally across all clients.
 * - Queues excess requests up to `maxQueueLength`.
 * - Rejects overflow immediately with HTTP 503 + Retry-After + structured JSON body.
 * - Cancels queued requests on client disconnect before any downstream handler or RPC runs.
 * - Always releases acquired slots on response finish, close, or error.
 */
export function createAdmissionController({
  maxConcurrent = 8,
  maxQueueLength = 32,
  retryAfterSeconds = 5,
} = {}) {
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new RangeError('maxConcurrent must be a positive integer');
  }
  if (!Number.isInteger(maxQueueLength) || maxQueueLength < 0) {
    throw new RangeError('maxQueueLength must be a non-negative integer');
  }
  if (!Number.isInteger(retryAfterSeconds) || retryAfterSeconds < 1) {
    throw new RangeError('retryAfterSeconds must be a positive integer');
  }

  let active = 0;
  const queue = [];

  function dispatchNext() {
    while (active < maxConcurrent && queue.length > 0) {
      const entry = queue.shift();
      if (entry.cancelled) continue;
      entry.admit();
    }
  }

  function acquire(req, res, next) {
    let released = false;
    active += 1;

    const release = () => {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      res.removeListener('finish', release);
      res.removeListener('close', release);
      dispatchNext();
    };

    res.once('finish', release);
    res.once('close', release);
    next();
  }

  function middleware(req, res, next) {
    if (active < maxConcurrent) {
      acquire(req, res, next);
      return;
    }

    if (queue.length >= maxQueueLength) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(503).json({
        error: 'Server is temporarily overloaded with expensive requests. Please retry later.',
        code: ErrorCode.SERVICE_OVERLOADED,
        retryAfterSeconds,
      });
    }

    const entry = {
      cancelled: false,
      admit() {
        req.removeListener('close', onDisconnect);
        res.removeListener('close', onDisconnect);
        if (req.aborted || res.writableEnded || res.destroyed) {
          return;
        }
        acquire(req, res, next);
      },
    };

    const onDisconnect = () => {
      if (entry.cancelled) return;
      entry.cancelled = true;
      const idx = queue.indexOf(entry);
      if (idx !== -1) {
        queue.splice(idx, 1);
      }
      req.removeListener('close', onDisconnect);
      res.removeListener('close', onDisconnect);
    };

    req.once('close', onDisconnect);
    res.once('close', onDisconnect);
    queue.push(entry);
  }

  middleware.stats = () => ({
    active,
    queued: queue.length,
    maxConcurrent,
    maxQueueLength,
    retryAfterSeconds,
  });

  return middleware;
}
