import { xdr } from "@stellar/stellar-sdk";
import { logger, generateCorrelationId, createIdleLogSampler } from "../logger.js";
import { withJitter } from "../poll-jitter.js";
import { runCoordinated } from "../coordination.js";

export class StreamWatcher {
  constructor(sorobanClient, contractId, parentLogger = logger, options = {}) {
    this.client = sorobanClient;
    this.contractId = contractId;
    this.timer = null;
    this.logger = parentLogger;
    this.idleSampler = createIdleLogSampler({
      watcherName: "StreamWatcher",
      sampleRate: options.idleLogSampleRate,
      summaryInterval: options.idleLogSummaryInterval,
    });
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
    if (this.idleSampler.shouldLogCycleStart()) {
      cycleLogger.info("StreamWatcher poll cycle started");
    }
    let hadWork = false;
    let hadError = false;
    let coordinationChanged = false;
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

        if (currentSeq >= endLedger + gracePeriod) {
          hadWork = true;
          cycleLogger.info({ streamId: i }, "ticking completed stream");
          const res = await runCoordinated(this.client, "stream", i, () =>
            this.client.invokeContract(
              this.contractId,
              "tick",
              [xdr.ScVal.scvU64(BigInt(i))],
              correlationId,
            ),
          );
          if (res?.skipped) {
            coordinationChanged = true;
          }
        }
      }
    } catch (err) {
      hadError = true;
      cycleLogger.error({ err: err.message }, "StreamWatcher poll error");
    } finally {
      this.idleSampler.recordCycleOutcome(cycleLogger, {
        hadWork,
        hadError,
        coordinationChanged,
        startMessage: "StreamWatcher poll cycle started",
      });
    }
  }
}
