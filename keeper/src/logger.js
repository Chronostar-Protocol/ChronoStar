import crypto from 'node:crypto';
import pino from 'pino';
import { config } from './config.js';

export const logger = pino({
  level: config.logLevel,
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

export function generateCorrelationId() {
  return crypto.randomUUID();
}

/**
 * Deterministic sampler for repetitive successful idle poll cycles (#540).
 * Keeps action outcomes, failures, and coordination/state changes unsampled
 * while periodically summarizing suppressed idle cycle counts.
 */
export function createIdleLogSampler({
  sampleRate = config.idleLogSampleRate ?? 1,
  summaryInterval = config.idleLogSummaryInterval ?? 100,
  watcherName = 'Watcher',
} = {}) {
  if (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1) {
    throw new RangeError('idleLogSampleRate must be a finite number between 0 and 1');
  }
  if (!Number.isInteger(summaryInterval) || summaryInterval <= 0) {
    throw new RangeError('idleLogSummaryInterval must be a positive integer');
  }

  let accumulator = 0;
  let suppressedCount = 0;
  let idleCyclesSinceSummary = 0;
  let lastStateKey = null;

  return {
    sampleRate,
    summaryInterval,
    shouldLogCycleStart() {
      return sampleRate >= 1;
    },
    getSuppressedCount() {
      return suppressedCount;
    },
    flushSummary(cycleLogger) {
      if (suppressedCount > 0) {
        cycleLogger.info(
          {
            watcher: watcherName,
            suppressedIdleCycles: suppressedCount,
            sampleRate,
            summaryInterval,
          },
          `${watcherName} suppressed repetitive idle poll cycles`,
        );
        suppressedCount = 0;
      }
      idleCyclesSinceSummary = 0;
    },
    recordCycleOutcome(
      cycleLogger,
      {
        hadWork = false,
        hadError = false,
        coordinationChanged = false,
        stateKey = null,
        startMessage = `${watcherName} poll cycle started`,
      } = {},
    ) {
      const stateChanged =
        coordinationChanged ||
        (stateKey !== null && lastStateKey !== null && stateKey !== lastStateKey);
      if (stateKey !== null) {
        lastStateKey = stateKey;
      }

      // Action outcomes, failures, and coordination/state changes are never dropped.
      if (hadError || hadWork || stateChanged) {
        if (stateChanged && sampleRate < 1) {
          cycleLogger.info(
            { watcher: watcherName, stateKey, coordinationChanged },
            `${watcherName} state changed`,
          );
        }
        return { emitted: true, suppressed: false };
      }

      // Full sampling: cycle start was already emitted eagerly.
      if (sampleRate >= 1) {
        return { emitted: true, suppressed: false };
      }

      idleCyclesSinceSummary += 1;
      accumulator += sampleRate;

      let emitted = false;
      if (accumulator >= 1 - 1e-12) {
        accumulator -= 1;
        cycleLogger.info({ watcher: watcherName, sampled: true, sampleRate }, startMessage);
        emitted = true;
      } else {
        suppressedCount += 1;
      }

      if (idleCyclesSinceSummary >= summaryInterval) {
        this.flushSummary(cycleLogger);
      }

      return { emitted, suppressed: !emitted };
    },
  };
}
