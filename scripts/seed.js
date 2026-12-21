#!/usr/bin/env node
/**
 * Seeds a local Soroban sandbox (or testnet) with real contract data so the
 * backend integration tests can read from deployed contracts.
 *
 * Steps:
 *  1. Ensure the source identity exists and is funded.
 *  2. Build (or locate) the three contract WASM binaries.
 *  3. Deploy ScheduleVault, RecurringStream and DCAPolicy.
 *  4. Native XLM (via its Stellar Asset Contract) is used as the token.
 *  5. Approve each contract to spend native XLM on behalf of the source.
 *  6. Create: 1 vault, 2 streams (owner + recipient lookups), 1 DCA policy.
 *  7. Optionally register a keeper with the KeeperCoordinator (#709).
 *
 * Environment variables (all optional):
 *   STELLAR_RPC_URL             RPC endpoint (default http://localhost:8000/soroban/rpc)
 *   STELLAR_NETWORK_PASSPHRASE  Network passphrase (default Standalone Network ; February 2017)
 *   SEED_SOURCE                 CLI identity to fund+deploy+seed (default chrono-deployer)
 *   SEED_RECIPIENT_A            First recipient identity (default chrono-recipient-a)
 *   SEED_RECIPIENT_B            Second recipient identity (default chrono-recipient-b)
 *   VAULT_CONTRACT_ID           Reuse an existing deployed vault contract
 *   STREAM_CONTRACT_ID          Reuse an existing deployed stream contract
 *   DCA_CONTRACT_ID             Reuse an existing deployed dca contract
 *   STELLAR_CLI                 Path to the stellar CLI binary (default `stellar`)
 *   COORDINATOR_CONTRACT_ID     Reuse an existing deployed keeper coordinator
 *   SEED_KEEPER                 CLI identity registered with the coordinator (default chrono-keeper)
 *   SEED_SKIP_COORDINATOR=1     Skip the coordinator step (same as --skip-coordinator)
 *
 * Coordinator step (#709): unless skipped, the script uses COORDINATOR_CONTRACT_ID
 * or deploys keeper_coordinator from its WASM. If neither is available the step
 * is reported as skipped, not failed. Registration is idempotent: the keeper is
 * only registered when `is_registered` returns false, so re-running the script
 * never registers it twice.
 *
 * Prints a JSON summary to stdout (logs go to stderr). The `counts` in it are
 * derived from what this run actually did (#710): for each record type,
 * `created`, `skipped` and `failed`, plus `errors` for every failure. A failed
 * record does not stop the remaining ones; the script exits 1 if any failed.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const defaultConfig = {
  rpcUrl: process.env.STELLAR_RPC_URL || 'http://localhost:8000/soroban/rpc',
  networkPassphrase:
    process.env.STELLAR_NETWORK_PASSPHRASE || 'Standalone Network ; February 2017',
  source: process.env.SEED_SOURCE || 'chrono-deployer',
  recipientA: process.env.SEED_RECIPIENT_A || 'chrono-recipient-a',
  recipientB: process.env.SEED_RECIPIENT_B || 'chrono-recipient-b',
  cli: process.env.STELLAR_CLI || 'stellar',
  vaultContractId: process.env.VAULT_CONTRACT_ID || '',
  streamContractId: process.env.STREAM_CONTRACT_ID || '',
  dcaContractId: process.env.DCA_CONTRACT_ID || '',
  coordinatorContractId: process.env.COORDINATOR_CONTRACT_ID || '',
  keeper: process.env.SEED_KEEPER || 'chrono-keeper',
  skipCoordinator:
    process.argv.includes('--skip-coordinator') ||
    ['1', 'true', 'yes'].includes(String(process.env.SEED_SKIP_COORDINATOR || '').toLowerCase()),
};

// The helpers below read the active configuration and CLI runner from here,
// so tests can run `seed()` against a fake `stellar` CLI.
let config = defaultConfig;
let runCli = spawnCli;

const WASM_NAMES = {
  vault: 'schedule_vault',
  stream: 'recurring_stream',
  dca: 'dca_policy',
  coordinator: 'keeper_coordinator',
};

const RECORD_KINDS = ['vaults', 'streams', 'dcas', 'coordinatorRegistrations'];

/** Per-run tally of what was actually created, skipped and failed (#710). */
export function createTally() {
  const counts = Object.fromEntries(RECORD_KINDS.map((k) => [k, { created: 0, skipped: 0, failed: 0 }]));
  return { counts, errors: [], skippedReasons: [] };
}

/**
 * Runs one record step and records its outcome. A step returns 'skipped' (or
 * { skipped: reason }) when it intentionally did nothing; a throw counts as a
 * failure and the run carries on with the next record.
 */
function attempt(tally, kind, label, step) {
  try {
    const outcome = step();
    if (outcome === 'skipped' || outcome?.skipped) {
      tally.counts[kind].skipped += 1;
      if (outcome?.skipped) tally.skippedReasons.push({ kind, label, reason: outcome.skipped });
    } else {
      tally.counts[kind].created += 1;
    }
  } catch (err) {
    tally.counts[kind].failed += 1;
    tally.errors.push({ kind, label, error: err.message });
    log(`${label} failed: ${err.message}`);
  }
}

/**
 * Seeds the network and returns the summary. `options.config` and
 * `options.runCli` let tests swap in a configuration and a fake CLI.
 */
export async function seed({ config: cfg = defaultConfig, runCli: cli = spawnCli } = {}) {
  config = cfg;
  runCli = cli;
  const tally = createTally();
  log(`Seeding ChronoStar sandbox at ${config.rpcUrl}`);

  ensureIdentity(config.source);
  fundAccount(config.source);
  ensureIdentity(config.recipientA);
  ensureIdentity(config.recipientB);

  const owner = identityAddress(config.source);
  const recipientA = identityAddress(config.recipientA);
  const recipientB = identityAddress(config.recipientB);

  const tokenId = nativeAssetId();

  const vaultContractId = config.vaultContractId || deployContract('vault');
  const streamContractId = config.streamContractId || deployContract('stream');
  const dcaContractId = config.dcaContractId || deployContract('dca');

  const currentLedger = readLedger(vaultContractId);
  log(`Current ledger: ${currentLedger}`);
  const releaseLedger = currentLedger + 1000;
  const expirationLedger = currentLedger + 10000;

  approveSpender(config.source, vaultContractId, tokenId, expirationLedger);
  approveSpender(config.source, streamContractId, tokenId, expirationLedger);
  approveSpender(config.source, dcaContractId, tokenId, expirationLedger);

  attempt(tally, 'vaults', 'vault', () => createVault(vaultContractId, config.source, recipientA, tokenId, releaseLedger));
  attempt(tally, 'streams', 'stream 1', () => createStream(streamContractId, config.source, recipientA, tokenId, 1));
  attempt(tally, 'streams', 'stream 2', () => createStream(streamContractId, config.source, recipientB, tokenId, 2));
  attempt(tally, 'dcas', 'dca policy', () => createDca(dcaContractId, config.source, recipientA, tokenId));

  let coordinatorContractId = config.coordinatorContractId || null;
  let keeper = null;
  attempt(tally, 'coordinatorRegistrations', 'coordinator registration', () => {
    if (config.skipCoordinator) return { skipped: 'skipped by --skip-coordinator / SEED_SKIP_COORDINATOR' };
    if (!coordinatorContractId) {
      if (!findWasm(WASM_NAMES.coordinator)) {
        return { skipped: 'keeper coordinator not deployed (no COORDINATOR_CONTRACT_ID and no keeper_coordinator.wasm)' };
      }
      coordinatorContractId = deployContract('coordinator');
    }
    ensureIdentity(config.keeper);
    fundAccount(config.keeper);
    keeper = identityAddress(config.keeper);
    if (isKeeperRegistered(coordinatorContractId, keeper)) {
      log(`Keeper ${keeper} is already registered; not registering again.`);
      return { skipped: 'keeper already registered' };
    }
    registerKeeper(coordinatorContractId, keeper);
    return 'created';
  });

  const failed = RECORD_KINDS.reduce((sum, k) => sum + tally.counts[k].failed, 0);
  return {
    ok: failed === 0,
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    vaultContractId,
    streamContractId,
    dcaContractId,
    coordinatorContractId,
    tokenContractId: tokenId,
    owner,
    recipientA,
    recipientB,
    keeper,
    counts: tally.counts,
    skipped: tally.skippedReasons,
    errors: tally.errors,
  };
}

// ---------- CLI helpers ----------

function spawnCli(args, options = {}) {
  const result = spawnSync(config.cli, args, {
    encoding: 'utf8',
    env: { ...process.env },
    ...options,
  });
  const stdout = (result.stdout || '').trim();
  const stderr = (result.stderr || '').trim();
  return {
    ok: result.status === 0,
    stdout,
    stderr,
    output: [stdout, stderr].join('\n'),
    code: result.status,
  };
}

function ensureIdentity(identity) {
  const result = runCli(['keys', 'generate', identity]);
  if (!result.ok && !/already exists/i.test(result.output)) {
    throw new Error(`Failed to create identity ${identity}: ${result.output}`);
  }
}

function fundAccount(identity) {
  const result = runCli([
    'keys', 'fund', identity,
    '--rpc-url', config.rpcUrl,
    '--network-passphrase', config.networkPassphrase,
  ]);
  if (!result.ok) {
    log(`Warning: funding ${identity} failed (${result.stderr})`);
  }
}

function identityAddress(identity) {
  const result = runCli(['keys', 'address', identity]);
  const match = result.stdout.match(/^G[A-Z0-9]{55}$/);
  if (!result.ok || !match) throw new Error(`Could not resolve ${identity}: ${result.output}`);
  return match[0];
}

function baseCliArgs() {
  return ['--rpc-url', config.rpcUrl, '--network-passphrase', config.networkPassphrase];
}

function nativeAssetId() {
  const result = runCli(['contract', 'id', 'asset', '--asset', 'native', ...baseCliArgs()]);
  const match = result.stdout.match(/^C[A-Z0-9]{55}$/);
  if (!result.ok || !match) throw new Error(`Could not resolve native asset id: ${result.output}`);
  return match[0];
}

function findWasm(name) {
  const root = config.repoRoot || repoRoot;
  const candidates = [
    path.join(root, 'contract', 'target', 'wasm32-unknown-unknown', 'release', `${name}.wasm`),
    path.join(root, 'contract', 'target', 'wasm32v1-none', 'release', `${name}.wasm`),
    path.join(root, 'contract', 'target', 'wasm64-unknown-unknown', 'release', `${name}.wasm`),
  ];
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

function deployContract(which) {
  const name = WASM_NAMES[which];
  const wasm = findWasm(name);
  if (!wasm) throw new Error(`WASM for ${which} not found. Run \`cargo build --release --target wasm32-unknown-unknown\` in contract/ first.`);

  log(`Deploying ${which}...`);
  const result = runCli(['contract', 'deploy', '--wasm', wasm, '--source', config.source, ...baseCliArgs()]);
  const id = (result.stdout.match(/C[A-Z0-9]{55}/) || [])[0];
  if (!result.ok || !id) throw new Error(`Deploy ${which} failed: ${result.output}`);
  log(`${which} deployed: ${id}`);
  return id;
}

function approveSpender(owner, contractId, tokenId, expirationLedger) {
  log(`Approving ${contractId} to spend native asset...`);
  const result = runCli([
    'contract', 'invoke',
    '--id', tokenId,
    '--source', owner,
    ...baseCliArgs(),
    '--',
    'approve',
    '--from', owner,
    '--spender', contractId,
    '--amount', '500000000',
    '--expiration_ledger', String(expirationLedger),
  ]);
  if (!result.ok) throw new Error(`approve failed for ${contractId}: ${result.output}`);
}

function readLedger(contractId) {
  const result = runCli([
    'contract', 'invoke',
    '--id', contractId,
    '--source', config.source,
    ...baseCliArgs(),
    '--',
    'current_ledger',
  ]);
  if (!result.ok) throw new Error(`current_ledger failed: ${result.output}`);
  const last = result.stdout.split('\n').map((l) => l.trim()).filter(Boolean).pop();
  const ledger = Number(last);
  if (!Number.isInteger(ledger)) throw new Error(`Unexpected current_ledger result: ${last}`);
  return ledger;
}

function createVault(contractId, owner, recipient, tokenId, releaseLedger) {
  log('Creating vault...');
  const result = runCli([
    'contract', 'invoke',
    '--id', contractId,
    '--source', owner,
    ...baseCliArgs(),
    '--',
    'create_vault',
    '--owner', owner,
    '--recipient', recipient,
    '--token', tokenId,
    '--amount', '100000000',
    '--release_ledger', String(releaseLedger),
    '--label', 'Integration test vault',
  ]);
  if (!result.ok) throw new Error(`create_vault failed: ${result.output}`);
}

function createStream(contractId, owner, recipient, tokenId, nth) {
  log(`Creating stream ${nth}...`);
  const result = runCli([
    'contract', 'invoke',
    '--id', contractId,
    '--source', owner,
    ...baseCliArgs(),
    '--',
    'create_stream',
    '--owner', owner,
    '--recipient', recipient,
    '--token', tokenId,
    '--total_amount', String(20000000 + nth),
    '--duration_ledgers', '10000',
    '--label', `Integration test stream ${nth}`,
  ]);
  if (!result.ok) throw new Error(`create_stream failed: ${result.output}`);
}

function createDca(contractId, owner, swapReceiver, tokenId) {
  log('Creating DCA policy...');
  const result = runCli([
    'contract', 'invoke',
    '--id', contractId,
    '--source', owner,
    ...baseCliArgs(),
    '--',
    'create_dca',
    '--owner', owner,
    '--token_in', tokenId,
    '--swap_receiver', swapReceiver,
    '--total_budget', '30000000',
    '--amount_per_swap', '3000000',
    '--interval_ledgers', '10000',
    '--label', 'Integration test dca',
  ]);
  if (!result.ok) throw new Error(`create_dca failed: ${result.output}`);
}

function isKeeperRegistered(coordinatorId, keeper) {
  const result = runCli([
    'contract', 'invoke',
    '--id', coordinatorId,
    '--source', config.keeper,
    ...baseCliArgs(),
    '--',
    'is_registered',
    '--keeper', keeper,
  ]);
  if (!result.ok) throw new Error(`is_registered failed: ${result.output}`);
  const last = result.stdout.split('\n').map((l) => l.trim()).filter(Boolean).pop();
  return last === 'true';
}

function registerKeeper(coordinatorId, keeper) {
  log(`Registering keeper ${keeper} with the coordinator...`);
  const result = runCli([
    'contract', 'invoke',
    '--id', coordinatorId,
    '--source', config.keeper,
    ...baseCliArgs(),
    '--',
    'register',
    '--keeper', keeper,
  ]);
  if (!result.ok) throw new Error(`register failed: ${result.output}`);
}

function log(message) {
  process.stderr.write(`[seed] ${message}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seed()
    .then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      if (!summary.ok) process.exit(1);
    })
    .catch((err) => {
      log(err.stack || err.message);
      process.exit(1);
    });
}
