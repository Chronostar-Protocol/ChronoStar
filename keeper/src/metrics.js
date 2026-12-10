/**
 * Bounded-cardinality latency and lateness histograms for ChronoStar Keeper (#536).
 *
 * Clearly separates:
 * - Ledger-based metrics (unit: ledgers):
 *   - `keeper_action_discovery_lateness_ledgers`: observed when a watcher discovers a due action
 *     (`currentLedger - dueLedger`), measuring how many ledgers past due the action was discovered.
 *     Buckets: [0, 1, 2, 5, 10, 25, 50, 100, +Inf].
 * - Wall-clock metrics (unit: milliseconds):
 *   - `keeper_action_queue_delay_ms`: elapsed wall-clock time between watcher discovery and
 *     contract submission start (after coordination claim acquisition).
 *     Buckets: [10, 50, 100, 250, 500, 1000, 2500, 5000, 15000, +Inf].
 *   - `keeper_action_confirmation_latency_ms`: elapsed wall-clock time from submission start
 *     to terminal outcome (`success`, `failed`, or `unresolved`).
 *     Buckets: [100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000, +Inf].
 *
 * Cardinality policy:
 * Labels are strictly bounded to `action_type` (`vault_release`, `stream_tick`, `dca_swap`, `other`)
 * and `outcome` (`success`, `failed`, `unresolved`). Individual vault/stream/DCA schedule IDs are
 * never attached as metric labels.
 */

export const DISCOVERY_LATENESS_BUCKETS_LEDGERS = Object.freeze([0, 1, 2, 5, 10, 25, 50, 100]);
export const QUEUE_DELAY_BUCKETS_MS = Object.freeze([10, 50, 100, 250, 500, 1000, 2500, 5000, 15000]);
export const CONFIRMATION_LATENCY_BUCKETS_MS = Object.freeze([
  100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000,
]);

export const ALLOWED_ACTION_TYPES = new Set(['vault_release', 'stream_tick', 'dca_swap', 'other']);
export const ALLOWED_OUTCOMES = new Set(['success', 'failed', 'unresolved']);

function normalizeActionType(actionType) {
  return ALLOWED_ACTION_TYPES.has(actionType) ? actionType : 'other';
}

function normalizeOutcome(outcome) {
  return ALLOWED_OUTCOMES.has(outcome) ? outcome : 'unresolved';
}

export function classifyInvocationOutcome(result, threw = false) {
  if (threw) return 'failed';
  const status = result?.status;
  if (!status || status === 'SUCCESS') return 'success';
  if (status === 'FAILED' || status === 'ERROR') return 'failed';
  if (status === 'PENDING' || status === 'NOT_FOUND' || status === 'DUPLICATE') return 'unresolved';
  return 'unresolved';
}

export class BoundedHistogram {
  constructor({ name, help, unit, buckets, labelNames }) {
    this.name = name;
    this.help = help;
    this.unit = unit;
    this.buckets = [...buckets].sort((a, b) => a - b);
    this.labelNames = [...labelNames];
    this.series = new Map();
  }

  _keyFor(labels) {
    return this.labelNames.map((k) => `${k}=${labels[k]}`).join(',');
  }

  observe(value, labels) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) return;

    const cleanLabels = {};
    for (const k of this.labelNames) {
      cleanLabels[k] = labels[k];
    }
    const key = this._keyFor(cleanLabels);

    let entry = this.series.get(key);
    if (!entry) {
      const bucketCounts = {};
      for (const b of this.buckets) {
        bucketCounts[String(b)] = 0;
      }
      bucketCounts['+Inf'] = 0;
      entry = {
        labels: cleanLabels,
        count: 0,
        sum: 0,
        buckets: bucketCounts,
      };
      this.series.set(key, entry);
    }

    entry.count += 1;
    entry.sum += numeric;
    for (const b of this.buckets) {
      if (numeric <= b) {
        entry.buckets[String(b)] += 1;
      }
    }
    entry.buckets['+Inf'] += 1;
  }

  snapshot() {
    return {
      name: this.name,
      help: this.help,
      unit: this.unit,
      buckets: [...this.buckets, '+Inf'],
      series: Array.from(this.series.values()).map((s) => ({
        labels: { ...s.labels },
        count: s.count,
        sum: s.sum,
        buckets: { ...s.buckets },
      })),
    };
  }

  toPrometheus() {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const s of this.series.values()) {
      const baseLabels = this.labelNames.map((k) => `${k}="${s.labels[k]}"`).join(',');
      for (const b of this.buckets) {
        const lbl = baseLabels ? `${baseLabels},le="${b}"` : `le="${b}"`;
        lines.push(`${this.name}_bucket{${lbl}} ${s.buckets[String(b)]}`);
      }
      const infLbl = baseLabels ? `${baseLabels},le="+Inf"` : `le="+Inf"`;
      lines.push(`${this.name}_bucket{${infLbl}} ${s.buckets['+Inf']}`);
      const suffix = baseLabels ? `{${baseLabels}}` : '';
      lines.push(`${this.name}_sum${suffix} ${s.sum}`);
      lines.push(`${this.name}_count${suffix} ${s.count}`);
    }
    return lines.join('\n');
  }
}

export class KeeperLatencyMetrics {
  constructor() {
    this.discoveryLatenessLedgers = new BoundedHistogram({
      name: 'keeper_action_discovery_lateness_ledgers',
      help: 'Ledger-based lateness (current_ledger - due_ledger) when a due action is discovered',
      unit: 'ledgers',
      buckets: DISCOVERY_LATENESS_BUCKETS_LEDGERS,
      labelNames: ['action_type'],
    });

    this.queueDelayMs = new BoundedHistogram({
      name: 'keeper_action_queue_delay_ms',
      help: 'Wall-clock delay in milliseconds between action discovery and RPC submission start',
      unit: 'milliseconds',
      buckets: QUEUE_DELAY_BUCKETS_MS,
      labelNames: ['action_type'],
    });

    this.confirmationLatencyMs = new BoundedHistogram({
      name: 'keeper_action_confirmation_latency_ms',
      help: 'Wall-clock latency in milliseconds from RPC submission start to terminal outcome',
      unit: 'milliseconds',
      buckets: CONFIRMATION_LATENCY_BUCKETS_MS,
      labelNames: ['action_type', 'outcome'],
    });
  }

  observeDiscoveryLateness(actionType, latenessLedgers) {
    const clamped = Math.max(0, Number(latenessLedgers) || 0);
    this.discoveryLatenessLedgers.observe(clamped, {
      action_type: normalizeActionType(actionType),
    });
  }

  observeQueueDelay(actionType, delayMs) {
    const clamped = Math.max(0, Number(delayMs) || 0);
    this.queueDelayMs.observe(clamped, {
      action_type: normalizeActionType(actionType),
    });
  }

  observeConfirmationLatency(actionType, outcome, latencyMs) {
    const clamped = Math.max(0, Number(latencyMs) || 0);
    this.confirmationLatencyMs.observe(clamped, {
      action_type: normalizeActionType(actionType),
      outcome: normalizeOutcome(outcome),
    });
  }

  snapshot() {
    return {
      ledgerBased: {
        discoveryLatenessLedgers: this.discoveryLatenessLedgers.snapshot(),
      },
      wallClockMs: {
        queueDelayMs: this.queueDelayMs.snapshot(),
        confirmationLatencyMs: this.confirmationLatencyMs.snapshot(),
      },
    };
  }

  toPrometheus() {
    return [
      this.discoveryLatenessLedgers.toPrometheus(),
      this.queueDelayMs.toPrometheus(),
      this.confirmationLatencyMs.toPrometheus(),
    ].join('\n\n');
  }
}

export const keeperMetrics = new KeeperLatencyMetrics();
