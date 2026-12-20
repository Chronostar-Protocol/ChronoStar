/**
 * Dry-run consistency report (#643).
 *
 * Runs every registered watcher against a single observed ledger snapshot
 * in read-only mode and returns a structured JSON report of eligible actions,
 * skipped reasons, and duplicate claims. No transaction is submitted.
 *
 * Usage (CLI):
 *   node keeper/src/dry-run-report.js [--json]
 *
 * Programmatic:
 *   import { runDryRunReport } from './dry-run-report.js';
 *   const report = await runDryRunReport(client, watchers, { ledger });
 */

import { xdr } from '@stellar/stellar-sdk';
import { config, validateConfig } from './config.js';
import { logger } from './logger.js';
import { SorobanClient } from './soroban-client.js';
import { VaultWatcher, StreamWatcher, DCAWatcher } from './watchers/index.js';

// ── Reason codes (stable; do not rename without a major version bump) ──────────

export const SKIP_REASON = Object.freeze({
  NOT_ACTIVE: 'NOT_ACTIVE',
  NOT_DUE: 'NOT_DUE',
  NO_ENTRY: 'NO_ENTRY',
  READ_ERROR: 'READ_ERROR',
});

// ── Per-watcher dry-run runners ───────────────────────────────────────────────

/**
 * @param {object} client
 * @param {string} contractId
 * @param {number} currentLedger
 * @returns {Promise<{eligible: object[], skipped: object[]}>}
 */
async function dryRunVault(client, contractId, currentLedger) {
  const eligible = [];
  const skipped = [];

  let vaultCount;
  try {
    vaultCount = await client.readContract(contractId, 'vault_count', []);
  } catch (err) {
    skipped.push({ watcher: 'vault', reason: SKIP_REASON.READ_ERROR, detail: err.message });
    return { eligible, skipped };
  }
  if (!vaultCount) return { eligible, skipped };

  const numVaults = Number(vaultCount);
  for (let i = 1; i <= numVaults; i++) {
    let vault;
    try {
      vault = await client.readContract(contractId, 'get_vault', [xdr.ScVal.scvU64(BigInt(i))]);
    } catch (err) {
      skipped.push({ watcher: 'vault', id: i, reason: SKIP_REASON.READ_ERROR, detail: err.message });
      continue;
    }
    if (!Array.isArray(vault) || vault.length === 0) {
      skipped.push({ watcher: 'vault', id: i, reason: SKIP_REASON.NO_ENTRY });
      continue;
    }
    const entry = vault[0];
    if (entry.status?.[0] !== 'Active') {
      skipped.push({ watcher: 'vault', id: i, reason: SKIP_REASON.NOT_ACTIVE, status: entry.status?.[0] });
      continue;
    }
    const releaseLedger = Number(entry.release_ledger);
    if (currentLedger >= releaseLedger) {
      eligible.push({ watcher: 'vault', id: i, action: 'release', releaseLedger, currentLedger });
    } else {
      skipped.push({ watcher: 'vault', id: i, reason: SKIP_REASON.NOT_DUE, releaseLedger, currentLedger });
    }
  }
  return { eligible, skipped };
}

/**
 * @param {object} client
 * @param {string} contractId
 * @param {number} currentLedger
 * @returns {Promise<{eligible: object[], skipped: object[]}>}
 */
async function dryRunStream(client, contractId, currentLedger) {
  const eligible = [];
  const skipped = [];

  let streamCount;
  try {
    streamCount = await client.readContract(contractId, 'stream_count', []);
  } catch (err) {
    skipped.push({ watcher: 'stream', reason: SKIP_REASON.READ_ERROR, detail: err.message });
    return { eligible, skipped };
  }
  if (!streamCount) return { eligible, skipped };

  const numStreams = Number(streamCount);
  for (let i = 1; i <= numStreams; i++) {
    let stream;
    try {
      stream = await client.readContract(contractId, 'get_stream', [xdr.ScVal.scvU64(BigInt(i))]);
    } catch (err) {
      skipped.push({ watcher: 'stream', id: i, reason: SKIP_REASON.READ_ERROR, detail: err.message });
      continue;
    }
    if (!Array.isArray(stream) || stream.length === 0) {
      skipped.push({ watcher: 'stream', id: i, reason: SKIP_REASON.NO_ENTRY });
      continue;
    }
    const entry = stream[0];
    if (entry.status?.[0] !== 'Active') {
      skipped.push({ watcher: 'stream', id: i, reason: SKIP_REASON.NOT_ACTIVE, status: entry.status?.[0] });
      continue;
    }
    const nextTick = Number(entry.next_tick_ledger ?? entry.next_execution_ledger ?? 0);
    if (currentLedger >= nextTick) {
      eligible.push({ watcher: 'stream', id: i, action: 'tick', nextTick, currentLedger });
    } else {
      skipped.push({ watcher: 'stream', id: i, reason: SKIP_REASON.NOT_DUE, nextTick, currentLedger });
    }
  }
  return { eligible, skipped };
}

/**
 * @param {object} client
 * @param {string} contractId
 * @param {number} currentLedger
 * @returns {Promise<{eligible: object[], skipped: object[]}>}
 */
async function dryRunDca(client, contractId, currentLedger) {
  const eligible = [];
  const skipped = [];

  let dcaCount;
  try {
    dcaCount = await client.readContract(contractId, 'dca_count', []);
  } catch (err) {
    skipped.push({ watcher: 'dca', reason: SKIP_REASON.READ_ERROR, detail: err.message });
    return { eligible, skipped };
  }
  if (!dcaCount) return { eligible, skipped };

  const numDcas = Number(dcaCount);
  for (let i = 1; i <= numDcas; i++) {
    let dca;
    try {
      dca = await client.readContract(contractId, 'get_dca', [xdr.ScVal.scvU64(BigInt(i))]);
    } catch (err) {
      skipped.push({ watcher: 'dca', id: i, reason: SKIP_REASON.READ_ERROR, detail: err.message });
      continue;
    }
    if (!Array.isArray(dca) || dca.length === 0) {
      skipped.push({ watcher: 'dca', id: i, reason: SKIP_REASON.NO_ENTRY });
      continue;
    }
    const entry = dca[0];
    if (entry.status?.[0] !== 'Active') {
      skipped.push({ watcher: 'dca', id: i, reason: SKIP_REASON.NOT_ACTIVE, status: entry.status?.[0] });
      continue;
    }
    const nextExec = Number(entry.next_execution_ledger);
    if (currentLedger >= nextExec) {
      eligible.push({ watcher: 'dca', id: i, action: 'execute_swap', nextExec, currentLedger });
    } else {
      skipped.push({ watcher: 'dca', id: i, reason: SKIP_REASON.NOT_DUE, nextExec, currentLedger });
    }
  }
  return { eligible, skipped };
}

// ── Duplicate-claim detection ─────────────────────────────────────────────────

/**
 * Returns items that appear more than once across all eligible lists (same
 * watcher + id). Two keeper processes may both decide to act on the same entry
 * before coordination fires; this surfaces that overlap explicitly.
 */
function detectDuplicates(eligible) {
  const seen = new Map();
  for (const item of eligible) {
    const key = `${item.watcher}:${item.id}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return eligible.filter((item) => seen.get(`${item.watcher}:${item.id}`) > 1);
}

// ── Main report runner ────────────────────────────────────────────────────────

/**
 * Run all watchers in dry-run mode against one ledger snapshot.
 *
 * @param {object} client     SorobanClient instance (already initialised)
 * @param {object} contracts  { vaultContractId, streamContractId, dcaContractId }
 * @param {object} [opts]
 * @param {number} [opts.ledger]  Override the observed ledger (useful in tests)
 * @returns {Promise<DryRunReport>}
 */
export async function runDryRunReport(client, contracts, opts = {}) {
  // Fetch the current ledger once and share it across all watchers so the
  // snapshot is consistent (#643 requirement: same ledger for all watchers).
  let currentLedger = opts.ledger;
  if (currentLedger === undefined) {
    const raw = await client.readContract(contracts.vaultContractId, 'current_ledger', []);
    currentLedger = Number(raw);
  }

  const [vaultResult, streamResult, dcaResult] = await Promise.all([
    dryRunVault(client, contracts.vaultContractId, currentLedger),
    dryRunStream(client, contracts.streamContractId, currentLedger),
    dryRunDca(client, contracts.dcaContractId, currentLedger),
  ]);

  const eligible = [
    ...vaultResult.eligible,
    ...streamResult.eligible,
    ...dcaResult.eligible,
  ];
  const skipped = [
    ...vaultResult.skipped,
    ...streamResult.skipped,
    ...dcaResult.skipped,
  ];
  const duplicates = detectDuplicates(eligible);

  return {
    generatedAt: new Date().toISOString(),
    ledger: currentLedger,
    summary: {
      eligible: eligible.length,
      skipped: skipped.length,
      duplicates: duplicates.length,
    },
    eligible,
    skipped,
    duplicates,
  };
}

// ── CLI entrypoint ────────────────────────────────────────────────────────────

if (process.argv[1] && process.argv[1].endsWith('dry-run-report.js')) {
  try {
    validateConfig();
  } catch (err) {
    logger.error({ err }, 'Invalid keeper configuration');
    process.exit(1);
  }

  const client = new SorobanClient();
  await client.init();

  const report = await runDryRunReport(client, {
    vaultContractId: config.vaultContractId,
    streamContractId: config.streamContractId,
    dcaContractId: config.dcaContractId,
  });

  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    logger.info({ report }, 'Dry-run consistency report');
    console.log('\nSummary:');
    console.log(`  Eligible:   ${report.summary.eligible}`);
    console.log(`  Skipped:    ${report.summary.skipped}`);
    console.log(`  Duplicates: ${report.summary.duplicates}`);
    console.log(`  Ledger:     ${report.ledger}`);
  }
}
