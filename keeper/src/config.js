export function parseMaintenanceWindow(value) {
  if (!value) return null;
  const [startText, endText, ...extra] = value.split('/');
  const start = new Date(startText);
  const end = new Date(endText);
  if (
    extra.length > 0 ||
    !startText?.endsWith('Z') ||
    !endText?.endsWith('Z') ||
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start >= end
  ) {
    throw new Error('MAINTENANCE_WINDOW_UTC must be START/END UTC timestamps with start before end');
  }
  return { start, end };
}

/** Mirrors MAX_LOCK_TTL_LEDGERS in contract/keeper-coordinator/src/lib.rs. */
export const MAX_COORDINATOR_LOCK_TTL_LEDGERS = 1000;

/**
 * Parses an integer env value strictly: "20" -> 20, but "20abc", "1.5" and
 * "" -> NaN, so validateConfig rejects them instead of parseInt silently
 * truncating (#714).
 */
export function parseStrictInt(value, fallback) {
  const text = value === undefined || value === '' ? String(fallback) : String(value).trim();
  return /^-?\d+$/.test(text) ? Number(text) : Number.NaN;
}

export const config = {
  keeperSecret: process.env.KEEPER_SECRET || '',
  vaultContractId: process.env.VAULT_CONTRACT_ID || '',
  streamContractId: process.env.STREAM_CONTRACT_ID || '',
  dcaContractId: process.env.DCA_CONTRACT_ID || '',
  coordinatorContractId: process.env.COORDINATOR_CONTRACT_ID || '',
  coordinatorLockTtlLedgers: parseStrictInt(process.env.COORDINATOR_LOCK_TTL_LEDGERS, 20),
  rpcUrl: process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org',
  networkPassphrase: process.env.STELLAR_NETWORK_PASSPHRASE || 'Test SDF Network ; September 2015',
  pollIntervalMs: parseInt(process.env.POLL_INTERVAL_MS || '30000', 10),
  maxLedgerStallMs: parseInt(process.env.MAX_LEDGER_STALL_MS || '120000', 10),
  port: parseInt(process.env.PORT || '3002', 10),
  logLevel: process.env.LOG_LEVEL || 'info',
  retryMaxAttempts: parseInt(process.env.RETRY_MAX_ATTEMPTS || '5', 10),
  retryBaseDelayMs: parseInt(process.env.RETRY_BASE_DELAY_MS || '1000', 10),
  retryMaxDelayMs: parseInt(process.env.RETRY_MAX_DELAY_MS || '30000', 10),
  maintenanceWindow: parseMaintenanceWindow(process.env.MAINTENANCE_WINDOW_UTC),

  // Fee budgeting configuration (#436)
  maxFeeStroops: parseInt(process.env.MAX_FEE_STROOPS || '1000000', 10), // 0.1 XLM per-tx limit (0 for unlimited)
  dailyFeeBudgetStroops: parseInt(process.env.DAILY_FEE_BUDGET_STROOPS || '50000000', 10), // 5 XLM daily limit (0 for unlimited)
  feeStatePath: process.env.FEE_STATE_PATH || '.keeper-fee-budget.json',

  // Durable execution journal configuration (#435)
  journalPath: process.env.JOURNAL_PATH || '.keeper-journal.json',
  journalMaxEntries: parseInt(process.env.JOURNAL_MAX_ENTRIES || '500', 10),
};

/**
 * Validates the loaded config at startup and fails fast with a clear error
 * listing every problem, instead of the keeper crashing later deep inside a
 * watcher/RPC call with a confusing error (#101).
 */
export function validateConfig(cfg = config) {
  const errors = [];

  if (!cfg.keeperSecret) errors.push('KEEPER_SECRET is required');
  if (!cfg.vaultContractId && !cfg.streamContractId && !cfg.dcaContractId) {
    errors.push(
      'At least one of VAULT_CONTRACT_ID, STREAM_CONTRACT_ID, DCA_CONTRACT_ID must be set'
    );
  }
  // RPC URL must be an absolute http(s) URL with a host (#714). `new URL`
  // alone accepts values like "localhost:8000" (scheme "localhost:") or
  // "ftp://...", which only fail later inside the SDK.
  let rpcUrl = null;
  try {
    rpcUrl = new URL(cfg.rpcUrl);
  } catch {
    errors.push(`STELLAR_RPC_URL is not a valid URL: "${cfg.rpcUrl}"`);
  }
  if (rpcUrl && !['http:', 'https:'].includes(rpcUrl.protocol)) {
    errors.push(`STELLAR_RPC_URL must use http or https, got "${rpcUrl.protocol}" in "${cfg.rpcUrl}"`);
  } else if (rpcUrl && !rpcUrl.hostname) {
    errors.push(`STELLAR_RPC_URL must include a host: "${cfg.rpcUrl}"`);
  }
  if (typeof cfg.networkPassphrase !== 'string' || cfg.networkPassphrase.trim() === '') {
    errors.push('STELLAR_NETWORK_PASSPHRASE is required');
  }
  // The coordinator contract rejects lock TTLs of 0 or above
  // MAX_LOCK_TTL_LEDGERS (1000), so catch both at startup (#714).
  if (cfg.coordinatorLockTtlLedgers !== undefined) {
    const ttl = cfg.coordinatorLockTtlLedgers;
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_COORDINATOR_LOCK_TTL_LEDGERS) {
      errors.push(
        `COORDINATOR_LOCK_TTL_LEDGERS must be a whole number from 1 to ${MAX_COORDINATOR_LOCK_TTL_LEDGERS}, got "${ttl}"`
      );
    }
  }
  if (!Number.isFinite(cfg.pollIntervalMs) || cfg.pollIntervalMs <= 0) {
    errors.push('POLL_INTERVAL_MS must be a positive number');
  }
  if (!Number.isFinite(cfg.maxLedgerStallMs) || cfg.maxLedgerStallMs <= 0) {
    errors.push('MAX_LEDGER_STALL_MS must be a positive number');
  }
  if (!Number.isFinite(cfg.port) || cfg.port <= 0 || cfg.port > 65535) {
    errors.push('PORT must be a valid port number (1-65535)');
  }
  if (!Number.isFinite(cfg.retryMaxAttempts) || cfg.retryMaxAttempts < 0) {
    errors.push('RETRY_MAX_ATTEMPTS must be a non-negative number');
  }
  if (!Number.isFinite(cfg.retryBaseDelayMs) || cfg.retryBaseDelayMs < 0) {
    errors.push('RETRY_BASE_DELAY_MS must be a non-negative number');
  }
  if (!Number.isSafeInteger(cfg.retryMaxDelayMs) || cfg.retryMaxDelayMs < 0 || cfg.retryMaxDelayMs > 2_147_483_647) {
    errors.push('RETRY_MAX_DELAY_MS must be a whole number between 0 and 2147483647');
  }
  if (cfg.retryBaseDelayMs > cfg.retryMaxDelayMs) {
    errors.push('RETRY_BASE_DELAY_MS must be less than or equal to RETRY_MAX_DELAY_MS');
  }
  if (!Number.isFinite(cfg.maxFeeStroops) || cfg.maxFeeStroops < 0) {
    errors.push('MAX_FEE_STROOPS must be a non-negative number');
  }
  if (!Number.isFinite(cfg.dailyFeeBudgetStroops) || cfg.dailyFeeBudgetStroops < 0) {
    errors.push('DAILY_FEE_BUDGET_STROOPS must be a non-negative number');
  }
  if (!Number.isFinite(cfg.journalMaxEntries) || cfg.journalMaxEntries <= 0) {
    errors.push('JOURNAL_MAX_ENTRIES must be a positive number');
  }

  if (errors.length > 0) {
    throw new Error(
      `Invalid keeper configuration:\n${errors.map((e) => `  - ${e}`).join('\n')}`
    );
  }
}

/** Capped exponential delay before the next keeper attempt. */
export function retryDelayMs(attempt, cfg = config) {
  if (cfg.retryBaseDelayMs === 0) return 0;
  return Math.min(cfg.retryMaxDelayMs, cfg.retryBaseDelayMs * 2 ** (attempt - 1));
}
