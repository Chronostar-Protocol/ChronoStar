import { xdr } from "@stellar/stellar-sdk";
import { logger, generateCorrelationId } from "../logger.js";
import { withJitter } from "../poll-jitter.js";
import { runCoordinated } from "../coordination.js";

export class StreamWatcher {
  constructor(sorobanClient, contractId, parentLogger = logger) {
    this.client = sorobanClient;
    this.contractId = contractId;
    this.timer = null;
    this.running = false;
    this.activePoll = null;
    this.logger = parentLogger;
  }

  start(pollIntervalMs) {
    if (this.running) {
      return this.activePoll;
    }
    this.running = true;
    this.pollIntervalMs = pollIntervalMs;
    this.logger.info({ contractId: this.contractId }, "StreamWatcher started");
    return this._runCycle();
  }

  _runCycle() {
    if (!this.running) {
      return null;
    }
    if (this.activePoll) {
      return this.activePoll;
    }
    let rawPoll;
    try {
      rawPoll = Promise.resolve(this.poll());
    } catch (err) {
      rawPoll = Promise.reject(err);
    }
    const pollPromise = rawPoll.finally(() => {
        if (this.activePoll === pollPromise) {
          this.activePoll = null;
        }
        if (this.running) {
          this.scheduleNext();
        }
      });
    this.activePoll = pollPromise;
    return pollPromise;
  }

  // Randomized jitter (#103) instead of a fixed setInterval so multiple
  // watcher/keeper instances don't all hit the RPC endpoint in lockstep.
  scheduleNext() {
    if (!this.running || this.timer !== null) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this._runCycle();
    }, withJitter(this.pollIntervalMs));
  }

  stop() {
    this.running = false;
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

        if (currentSeq >= endLedger + gracePeriod) {
          cycleLogger.info({ streamId: i }, "ticking completed stream");
          await runCoordinated(this.client, "stream", i, () =>
            this.client.invokeContract(
              this.contractId,
              "tick",
              [xdr.ScVal.scvU64(BigInt(i))],
              correlationId,
            ),
          );
        }
      }
    } catch (err) {
      cycleLogger.error({ err: err.message }, "StreamWatcher poll error");
    }
  }
}
