import { xdr } from "@stellar/stellar-sdk";
import { logger, generateCorrelationId } from "../logger.js";
import { withJitter } from "../poll-jitter.js";
import { runCoordinated } from "../coordination.js";
import { keeperMetrics, classifyInvocationOutcome } from "../metrics.js";

export class StreamWatcher {
  constructor(sorobanClient, contractId, parentLogger = logger, options = {}) {
    this.client = sorobanClient;
    this.contractId = contractId;
    this.timer = null;
    this.logger = parentLogger;
    this.metrics = options.metrics || sorobanClient?.metrics || keeperMetrics;
    this.now = options.now || sorobanClient?.now || Date.now;
  }

  start(pollIntervalMs) {
    this.logger.info({ contractId: this.contractId }, "StreamWatcher started");
    this.pollIntervalMs = pollIntervalMs;
    this.poll();
    this.scheduleNext();
  }

  // Randomized jitter (#103) instead of a fixed setInterval so multiple
  // watcher/keeper instances don't all hit the RPC endpoint in lockstep.
  scheduleNext() {
    this.timer = setTimeout(() => {
      this.poll().finally(() => this.scheduleNext());
    }, withJitter(this.pollIntervalMs));
  }

  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async poll() {
    const correlationId = generateCorrelationId();
    const cycleLogger = this.logger.child({ correlationId });
    cycleLogger.info("StreamWatcher poll cycle started");
    try {
      const streamCount = await this.client.readContract(this.contractId, "stream_count", []);
      if (!streamCount) return;

      const numStreams = Number(streamCount);
      const currentSeq = Number(
        await this.client.readContract(this.contractId, "current_ledger", []),
      );
      for (let i = 1; i <= numStreams; i++) {
        const stream = await this.client.readContract(this.contractId, "get_stream", [
          xdr.ScVal.scvU64(BigInt(i)),
        ]);
        if (!Array.isArray(stream) || stream.length === 0) continue;
        const entry = stream[0];
        const status = entry.status?.[0];
        // Skip anything that is not Active. This includes Paused streams,
        // which must not be ticked while halted.
        if (status === "Paused") {
          cycleLogger.debug({ streamId: i }, "skipping paused stream");
          continue;
        }
        if (status !== "Active") continue;

        const endLedger = Number(entry.end_ledger);
        const gracePeriod = Number(entry.grace_period_ledgers || 0);
        const dueLedger = endLedger + gracePeriod;

        if (currentSeq >= dueLedger) {
          const discoveredAt = this.now();
          this.metrics.observeDiscoveryLateness("stream_tick", currentSeq - dueLedger);
          cycleLogger.info({ streamId: i }, "ticking completed stream");
          await runCoordinated(this.client, "stream", i, async () => {
            const submittedAt = this.now();
            this.metrics.observeQueueDelay("stream_tick", submittedAt - discoveredAt);
            try {
              const result = await this.client.invokeContract(
                this.contractId,
                "tick",
                [xdr.ScVal.scvU64(BigInt(i))],
                correlationId,
              );
              const outcome = classifyInvocationOutcome(result, false);
              this.metrics.observeConfirmationLatency("stream_tick", outcome, this.now() - submittedAt);
              return result;
            } catch (err) {
              this.metrics.observeConfirmationLatency("stream_tick", "failed", this.now() - submittedAt);
              throw err;
            }
          });
        }
      }
    } catch (err) {
      cycleLogger.error({ err: err.message }, "StreamWatcher poll error");
    }
  }
}
