import fs from 'node:fs';
import { xdr } from '@stellar/stellar-sdk';
import { config as defaultConfig } from './config.js';

export const PLAN_SCHEMA_VERSION = '1.0.0';
export const OBSERVATION_DISCLAIMER =
  'Observation snapshot only; not a guarantee of later eligibility or execution.';

const RESOURCE_ORDER = { vault: 0, stream: 1, dca: 2 };

function normalizeStatus(rawStatus) {
  if (Array.isArray(rawStatus)) return String(rawStatus[0] ?? 'Unknown');
  if (typeof rawStatus === 'string') return rawStatus;
  return 'Unknown';
}

function sortActions(actions) {
  return [...actions].sort((a, b) => {
    const rDiff = (RESOURCE_ORDER[a.resource] ?? 99) - (RESOURCE_ORDER[b.resource] ?? 99);
    if (rDiff !== 0) return rDiff;
    return a.id - b.id;
  });
}

function evaluateVault(entry, id, contractId, observedLedger) {
  const status = normalizeStatus(entry?.status);
  const targetLedger = Number(entry?.release_ledger ?? 0);
  const remainingLedgers = Math.max(0, targetLedger - observedLedger);

  if (status !== 'Active') {
    return {
      resource: 'vault',
      id,
      contractId,
      method: 'release',
      status,
      due: false,
      reason: `skipped: vault status is ${status} at ledger ${observedLedger}`,
      observedLedger,
      targetLedger,
      remainingLedgers,
    };
  }

  const due = observedLedger >= targetLedger;
  return {
    resource: 'vault',
    id,
    contractId,
    method: 'release',
    status,
    due,
    reason: due
      ? `due: observed ledger ${observedLedger} >= release_ledger ${targetLedger} (status Active)`
      : `skipped: observed ledger ${observedLedger} < release_ledger ${targetLedger} (${remainingLedgers} ledgers remaining, status Active)`,
    observedLedger,
    targetLedger,
    remainingLedgers,
  };
}

function evaluateStream(entry, id, contractId, observedLedger) {
  const status = normalizeStatus(entry?.status);
  const endLedger = Number(entry?.end_ledger ?? 0);
  const gracePeriod = Number(entry?.grace_period_ledgers ?? 0);
  const targetLedger = endLedger + gracePeriod;
  const remainingLedgers = Math.max(0, targetLedger - observedLedger);

  if (status !== 'Active') {
    return {
      resource: 'stream',
      id,
      contractId,
      method: 'tick',
      status,
      due: false,
      reason: `skipped: stream status is ${status} at ledger ${observedLedger}`,
      observedLedger,
      targetLedger,
      remainingLedgers,
    };
  }

  const due = observedLedger >= targetLedger;
  return {
    resource: 'stream',
    id,
    contractId,
    method: 'tick',
    status,
    due,
    reason: due
      ? `due: observed ledger ${observedLedger} >= end_ledger+grace ${targetLedger} (status Active)`
      : `skipped: observed ledger ${observedLedger} < end_ledger+grace ${targetLedger} (${remainingLedgers} ledgers remaining, status Active)`,
    observedLedger,
    targetLedger,
    remainingLedgers,
  };
}

function evaluateDca(entry, id, contractId, observedLedger) {
  const status = normalizeStatus(entry?.status);
  const targetLedger = Number(entry?.next_execution_ledger ?? 0);
  const remainingLedgers = Math.max(0, targetLedger - observedLedger);

  if (status !== 'Active') {
    return {
      resource: 'dca',
      id,
      contractId,
      method: 'execute_swap',
      status,
      due: false,
      reason: `skipped: dca status is ${status} at ledger ${observedLedger}`,
      observedLedger,
      targetLedger,
      remainingLedgers,
    };
  }

  const due = observedLedger >= targetLedger;
  return {
    resource: 'dca',
    id,
    contractId,
    method: 'execute_swap',
    status,
    due,
    reason: due
      ? `due: observed ledger ${observedLedger} >= next_execution_ledger ${targetLedger} (status Active)`
      : `skipped: observed ledger ${observedLedger} < next_execution_ledger ${targetLedger} (${remainingLedgers} ledgers remaining, status Active)`,
    observedLedger,
    targetLedger,
    remainingLedgers,
  };
}

function buildPlanEnvelope({ deployment, observedLedger, source, actions }) {
  const sorted = sortActions(actions);
  const dueCount = sorted.filter((a) => a.due).length;
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    observationOnly: true,
    disclaimer: OBSERVATION_DISCLAIMER,
    source,
    deployment: {
      networkPassphrase: deployment.networkPassphrase,
      rpcUrl: deployment.rpcUrl || null,
      contracts: {
        vault: deployment.vaultContractId || null,
        stream: deployment.streamContractId || null,
        dca: deployment.dcaContractId || null,
      },
    },
    observedLedger,
    summary: {
      total: sorted.length,
      due: dueCount,
      skipped: sorted.length - dueCount,
    },
    actions: sorted,
  };
}

/**
 * Builds a deterministic read-only execution plan from a sanitized offline discovery fixture
 * without contacting any Soroban RPC or requiring any signing secret (#537).
 */
export function buildExecutionPlanFromFixture(fixture) {
  if (!fixture || typeof fixture !== 'object') {
    throw new Error('Invalid discovery fixture: expected a JSON object');
  }
  const observedLedger = Number(fixture.observedLedger);
  if (!Number.isInteger(observedLedger) || observedLedger < 0) {
    throw new Error('Invalid discovery fixture: observedLedger must be a non-negative integer');
  }

  const deployment = {
    networkPassphrase: fixture.deployment?.networkPassphrase || 'offline-fixture',
    rpcUrl: null,
    vaultContractId: fixture.deployment?.contracts?.vault || '',
    streamContractId: fixture.deployment?.contracts?.stream || '',
    dcaContractId: fixture.deployment?.contracts?.dca || '',
  };

  const actions = [];
  for (const item of fixture.vaults || []) {
    actions.push(evaluateVault(item, Number(item.id), deployment.vaultContractId, observedLedger));
  }
  for (const item of fixture.streams || []) {
    actions.push(evaluateStream(item, Number(item.id), deployment.streamContractId, observedLedger));
  }
  for (const item of fixture.dcas || []) {
    actions.push(evaluateDca(item, Number(item.id), deployment.dcaContractId, observedLedger));
  }

  return buildPlanEnvelope({
    deployment,
    observedLedger,
    source: 'fixture',
    actions,
  });
}

/**
 * Loads a sanitized JSON fixture file from disk and produces a deterministic execution plan.
 */
export function loadExecutionPlanFromFixtureFile(fixturePath) {
  const raw = fs.readFileSync(fixturePath, 'utf8');
  return buildExecutionPlanFromFixture(JSON.parse(raw));
}

/**
 * Performs read-only discovery against configured contracts via SorobanClient.readContract
 * (no signing secret, no writes, no coordinator claims) and returns a deterministic JSON plan.
 */
export async function buildExecutionPlan(client, cfg = defaultConfig) {
  const actions = [];
  let observedLedger = null;

  async function observeLedger(contractId) {
    const seq = Number(await client.readContract(contractId, 'current_ledger', []));
    if (observedLedger === null || seq > observedLedger) {
      observedLedger = seq;
    }
    return seq;
  }

  if (cfg.vaultContractId) {
    const ledger = await observeLedger(cfg.vaultContractId);
    const count = Number((await client.readContract(cfg.vaultContractId, 'vault_count', [])) || 0);
    for (let i = 1; i <= count; i++) {
      const vault = await client.readContract(cfg.vaultContractId, 'get_vault', [
        xdr.ScVal.scvU64(BigInt(i)),
      ]);
      if (!Array.isArray(vault) || vault.length === 0) continue;
      actions.push(evaluateVault(vault[0], i, cfg.vaultContractId, ledger));
    }
  }

  if (cfg.streamContractId) {
    const ledger = await observeLedger(cfg.streamContractId);
    const count = Number((await client.readContract(cfg.streamContractId, 'stream_count', [])) || 0);
    for (let i = 1; i <= count; i++) {
      const stream = await client.readContract(cfg.streamContractId, 'get_stream', [
        xdr.ScVal.scvU64(BigInt(i)),
      ]);
      if (!Array.isArray(stream) || stream.length === 0) continue;
      actions.push(evaluateStream(stream[0], i, cfg.streamContractId, ledger));
    }
  }

  if (cfg.dcaContractId) {
    const ledger = await observeLedger(cfg.dcaContractId);
    const count = Number((await client.readContract(cfg.dcaContractId, 'dca_count', [])) || 0);
    for (let i = 1; i <= count; i++) {
      const dca = await client.readContract(cfg.dcaContractId, 'get_dca', [
        xdr.ScVal.scvU64(BigInt(i)),
      ]);
      if (!Array.isArray(dca) || dca.length === 0) continue;
      actions.push(evaluateDca(dca[0], i, cfg.dcaContractId, ledger));
    }
  }

  return buildPlanEnvelope({
    deployment: cfg,
    observedLedger: observedLedger ?? 0,
    source: 'rpc',
    actions,
  });
}

/** Deterministic pretty-printed JSON serialization. */
export function formatExecutionPlanJson(plan) {
  return `${JSON.stringify(plan, null, 2)}\n`;
}
