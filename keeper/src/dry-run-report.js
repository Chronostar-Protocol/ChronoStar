/**
 * Dry-run consistency report across all watchers (#643).
 *
 * Reads on-chain state for vaults, streams, and DCAs without submitting any
 * transactions. Prints a JSON report to stdout and exits with code 0 when
 * no actionable items are found, or code 1 when at least one entry requires
 * keeper attention (useful for CI / alerting pipelines).
 *
 * Usage:
 *   node --experimental-vm-modules keeper/src/dry-run-report.js
 *   DRY_RUN=true node keeper/src/index.js   # (also honours this env var in the daemon)
 */

import { xdr } from '@stellar/stellar-sdk';
import { config, validateConfig } from './config.js';
import { logger } from './logger.js';
import { SorobanClient } from './soroban-client.js';

async function collectVaults(client) {
  const findings = [];
  try {
    const currentLedger = await client.readContract(config.vaultContractId, 'current_ledger', []);
    const vaultCount = await client.readContract(config.vaultContractId, 'vault_count', []);
    const numVaults = Number(vaultCount ?? 0);

    for (let i = 1; i <= numVaults; i++) {
      const vault = await client.readContract(
        config.vaultContractId,
        'get_vault',
        [xdr.ScVal.scvU64(BigInt(i))],
      );
      if (!vault) continue;
      const needsRelease =
        vault.unlock_ledger !== undefined &&
        Number(vault.unlock_ledger) <= Number(currentLedger) &&
        !vault.released;
      if (needsRelease) {
        findings.push({ type: 'vault', id: i, unlock_ledger: Number(vault.unlock_ledger) });
      }
    }
  } catch (err) {
    logger.warn({ err: err.message }, 'dry-run: vault scan error');
  }
  return findings;
}

async function collectStreams(client) {
  const findings = [];
  try {
    const currentLedger = await client.readContract(config.streamContractId, 'current_ledger', []);
    const streamCount = await client.readContract(config.streamContractId, 'stream_count', []);
    const numStreams = Number(streamCount ?? 0);

    for (let i = 1; i <= numStreams; i++) {
      const stream = await client.readContract(
        config.streamContractId,
        'get_stream',
        [xdr.ScVal.scvU64(BigInt(i))],
      );
      if (!stream) continue;
      const needsDisbursement =
        stream.next_disburse_ledger !== undefined &&
        Number(stream.next_disburse_ledger) <= Number(currentLedger) &&
        !stream.cancelled;
      if (needsDisbursement) {
        findings.push({ type: 'stream', id: i, next_disburse_ledger: Number(stream.next_disburse_ledger) });
      }
    }
  } catch (err) {
    logger.warn({ err: err.message }, 'dry-run: stream scan error');
  }
  return findings;
}

async function collectDCAs(client) {
  const findings = [];
  try {
    const currentLedger = await client.readContract(config.dcaContractId, 'current_ledger', []);
    const dcaCount = await client.readContract(config.dcaContractId, 'dca_count', []);
    const numDCAs = Number(dcaCount ?? 0);

    for (let i = 1; i <= numDCAs; i++) {
      const dca = await client.readContract(
        config.dcaContractId,
        'get_dca',
        [xdr.ScVal.scvU64(BigInt(i))],
      );
      if (!dca) continue;
      const needsSwap =
        dca.next_swap_ledger !== undefined &&
        Number(dca.next_swap_ledger) <= Number(currentLedger) &&
        !dca.cancelled;
      if (needsSwap) {
        findings.push({ type: 'dca', id: i, next_swap_ledger: Number(dca.next_swap_ledger) });
      }
    }
  } catch (err) {
    logger.warn({ err: err.message }, 'dry-run: DCA scan error');
  }
  return findings;
}

async function main() {
  try {
    validateConfig();
  } catch (err) {
    logger.error({ err }, 'Invalid keeper configuration');
    process.exit(1);
  }

  const client = new SorobanClient();
  await client.init();

  const [vaultFindings, streamFindings, dcaFindings] = await Promise.all([
    collectVaults(client),
    collectStreams(client),
    collectDCAs(client),
  ]);

  const allFindings = [...vaultFindings, ...streamFindings, ...dcaFindings];
  const report = {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    summary: {
      vaultsActionable: vaultFindings.length,
      streamsActionable: streamFindings.length,
      dcasActionable: dcaFindings.length,
      total: allFindings.length,
    },
    findings: allFindings,
  };

  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  process.exit(allFindings.length > 0 ? 1 : 0);
}

main().catch((err) => {
  logger.error({ err }, 'dry-run-report failed');
  process.exit(2);
});
