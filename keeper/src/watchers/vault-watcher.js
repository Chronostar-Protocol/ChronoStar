import { xdr } from '@stellar/stellar-sdk';
import { logger, generateCorrelationId } from '../logger.js';
import { withJitter } from '../poll-jitter.js';
import { runCoordinated } from '../coordination.js';

export class VaultWatcher {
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
    this.logger.info({ contractId: this.contractId }, 'VaultWatcher started');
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
    cycleLogger.info('VaultWatcher poll cycle started');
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
          cycleLogger.info({ vaultId: i }, 'releasing vault');
          await runCoordinated(this.client, 'vault', i, () => this.client.invokeContract(
            this.contractId,
            'release',
            [xdr.ScVal.scvU64(BigInt(i))],
            correlationId,
          ));
        }
      }
    } catch (err) {
      cycleLogger.error({ err: err.message }, 'VaultWatcher poll error');
    }
  }
}
