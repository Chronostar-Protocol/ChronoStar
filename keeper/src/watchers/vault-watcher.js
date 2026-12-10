import { xdr } from '@stellar/stellar-sdk';
import { logger, generateCorrelationId, createIdleLogSampler } from '../logger.js';
import { withJitter } from '../poll-jitter.js';
import { runCoordinated } from '../coordination.js';

export class VaultWatcher {
  constructor(sorobanClient, contractId, parentLogger = logger, options = {}) {
    this.client = sorobanClient;
    this.contractId = contractId;
    this.timer = null;
    this.logger = parentLogger;
    this.idleSampler = createIdleLogSampler({
      watcherName: 'VaultWatcher',
      sampleRate: options.idleLogSampleRate,
      summaryInterval: options.idleLogSummaryInterval,
    });
  }

  start(pollIntervalMs) {
    this.logger.info({ contractId: this.contractId }, 'VaultWatcher started');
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
      cycleLogger.info('VaultWatcher poll cycle started');
    }
    let hadWork = false;
    let hadError = false;
    let coordinationChanged = false;
    try {
      const currentLedger = await this.client.readContract(
        this.contractId,
        'current_ledger',
        [],
      );
      if (!currentLedger) return;

      const vaultCount = await this.client.readContract(
        this.contractId,
        'vault_count',
        [],
      );
      if (!vaultCount) return;

      const numVaults = Number(vaultCount);
      for (let i = 1; i <= numVaults; i++) {
        const vault = await this.client.readContract(
          this.contractId,
          'get_vault',
          [xdr.ScVal.scvU64(BigInt(i))],
        );
        if (!Array.isArray(vault) || vault.length === 0) continue;
        const entry = vault[0];
        if (entry.status?.[0] !== 'Active') continue;

        const releaseLedger = Number(entry.release_ledger);
        const currentSeq = Number(currentLedger);
        if (currentSeq >= releaseLedger) {
          hadWork = true;
          cycleLogger.info({ vaultId: i }, 'releasing vault');
          const res = await runCoordinated(this.client, 'vault', i, () => this.client.invokeContract(
            this.contractId,
            'release',
            [xdr.ScVal.scvU64(BigInt(i))],
            correlationId,
          ));
          if (res?.skipped) {
            coordinationChanged = true;
          }
        }
      }
    } catch (err) {
      hadError = true;
      cycleLogger.error({ err: err.message }, 'VaultWatcher poll error');
    } finally {
      this.idleSampler.recordCycleOutcome(cycleLogger, {
        hadWork,
        hadError,
        coordinationChanged,
        startMessage: 'VaultWatcher poll cycle started',
      });
    }
  }
}
