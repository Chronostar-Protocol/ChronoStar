export const DEFAULT_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const DEFAULT_MAINNET_PASSPHRASE = "Public Global Stellar Network ; September 2015";

export function getTransactionExplorerUrl(hash: string): string {
  const base =
    process.env.NEXT_PUBLIC_STELLAR_EXPLORER?.trim().replace(/\/+$/, "") ||
    "https://stellar.expert/explorer/testnet";
  return `${base}/tx/${encodeURIComponent(hash)}`;
}

/** Environment variables accepted by {@link resolveNetworkPassphrase}. */
export interface NetworkPassphraseEnv {
  /** Legacy alias, kept for existing deployments. Takes precedence (see below). */
  NEXT_PUBLIC_NETWORK_PASSPHRASE?: string;
  /** Canonical variable documented in `.env.example` / `DEPLOY.md`. */
  NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE?: string;
  NEXT_PUBLIC_ENVIRONMENT?: string;
  NODE_ENV?: string;
}

/**
 * The single source of truth for the frontend network passphrase (#667).
 * Signing (`contracts.ts`) and display / wallet-mismatch checks
 * (`network.ts` -> `store.tsx`) must all resolve through this helper so they
 * can never disagree.
 *
 * Precedence (unchanged from the previous signing path in this file, so no
 * deployment silently switches networks):
 *   1. `NEXT_PUBLIC_NETWORK_PASSPHRASE` (legacy alias)
 *   2. `NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE` (canonical)
 *   3. Environment default: public passphrase when
 *      `NEXT_PUBLIC_ENVIRONMENT` (falling back to `NODE_ENV`) is `mainnet`
 *      or `production`, otherwise the testnet passphrase.
 *
 * Blank / whitespace-only values are treated as unset. Set only one of the
 * two passphrase variables; if both are set, the legacy alias wins.
 */
export function resolveNetworkPassphrase(env: NetworkPassphraseEnv = {}): string {
  const legacy = env.NEXT_PUBLIC_NETWORK_PASSPHRASE?.trim();
  if (legacy) {
    return legacy;
  }
  const configured = env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE?.trim();
  if (configured) {
    return configured;
  }
  const environment = (
    env.NEXT_PUBLIC_ENVIRONMENT?.trim() ||
    env.NODE_ENV?.trim() ||
    "testnet"
  ).toLowerCase();
  if (environment === "mainnet" || environment === "production") {
    return DEFAULT_MAINNET_PASSPHRASE;
  }
  return DEFAULT_TESTNET_PASSPHRASE;
}

export function getNetworkPassphrase(): string {
  return resolveNetworkPassphrase(
    typeof process !== "undefined" && process.env ? process.env : {},
  );
}

export const config = {
  vaultContractId:
    (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_VAULT_CONTRACT_ID) || "",
  streamContractId:
    (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_STREAM_CONTRACT_ID) || "",
  dcaContractId: (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_DCA_CONTRACT_ID) || "",
  rpcUrl:
    (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_STELLAR_RPC_URL) ||
    "https://soroban-testnet.stellar.org",
  networkPassphrase: getNetworkPassphrase(),
  environment:
    (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_ENVIRONMENT) || "testnet",
};

// ── Configuration validation ──────────────────────────────────────────────────

export interface ConfigValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const URL_RE = /^https?:\/\/.+/;
/** Soroban contract IDs start with C and are 56 characters long (base32). */
const CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

/**
 * Validates the runtime configuration. Returns actionable error and warning
 * messages so misconfiguration is surfaced before it causes silent failures.
 */
export function validateConfig(cfg: typeof config): ConfigValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!cfg.rpcUrl) {
    errors.push("NEXT_PUBLIC_STELLAR_RPC_URL is required but not set");
  } else if (!URL_RE.test(cfg.rpcUrl)) {
    errors.push(`NEXT_PUBLIC_STELLAR_RPC_URL must be a valid URL, got: "${cfg.rpcUrl}"`);
  }

  if (!cfg.networkPassphrase) {
    errors.push("Network passphrase is required but resolved to empty");
  }

  if (!cfg.vaultContractId) {
    warnings.push("NEXT_PUBLIC_VAULT_CONTRACT_ID is not set — vault actions will be disabled");
  } else if (!CONTRACT_ID_RE.test(cfg.vaultContractId)) {
    errors.push("NEXT_PUBLIC_VAULT_CONTRACT_ID does not look like a valid contract ID");
  }

  if (!cfg.streamContractId) {
    warnings.push("NEXT_PUBLIC_STREAM_CONTRACT_ID is not set — stream actions will be disabled");
  } else if (!CONTRACT_ID_RE.test(cfg.streamContractId)) {
    errors.push("NEXT_PUBLIC_STREAM_CONTRACT_ID does not look like a valid contract ID");
  }

  if (!cfg.dcaContractId) {
    warnings.push("NEXT_PUBLIC_DCA_CONTRACT_ID is not set — DCA actions will be disabled");
  } else if (!CONTRACT_ID_RE.test(cfg.dcaContractId)) {
    errors.push("NEXT_PUBLIC_DCA_CONTRACT_ID does not look like a valid contract ID");
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Logs configuration warnings and errors at startup. Safe to call at module
 * load time; never throws in production.
 */
export function assertConfig(cfg: typeof config = config): void {
  const result = validateConfig(cfg);
  for (const w of result.warnings) {
    console.warn(`[ChronoStar config] ${w}`);
  }
  if (!result.valid && process.env.NODE_ENV === "development") {
    console.error(
      "[ChronoStar config] Configuration errors:\n" +
        result.errors.map((e) => `  • ${e}`).join("\n"),
    );
  }
}
