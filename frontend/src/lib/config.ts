export const DEFAULT_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const DEFAULT_MAINNET_PASSPHRASE = "Public Global Stellar Network ; September 2015";

export function getTransactionExplorerUrl(hash: string): string {
  const base =
    process.env.NEXT_PUBLIC_STELLAR_EXPLORER?.trim().replace(/\/+$/, "") ||
    "https://stellar.expert/explorer/testnet";
  return `${base}/tx/${encodeURIComponent(hash)}`;
}

export function getNetworkPassphrase(): string {
  if (typeof process !== "undefined" && process.env) {
    if (process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE) {
      return process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE;
    }
    if (process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE) {
      return process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE;
    }
    const env = (
      process.env.NEXT_PUBLIC_ENVIRONMENT ||
      process.env.NODE_ENV ||
      "testnet"
    ).toLowerCase();
    if (env === "mainnet" || env === "production") {
      return DEFAULT_MAINNET_PASSPHRASE;
    }
  }
  return DEFAULT_TESTNET_PASSPHRASE;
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
