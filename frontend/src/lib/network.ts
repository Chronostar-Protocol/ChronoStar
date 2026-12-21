import { getNetworkPassphrase } from "./config";

export const DEFAULT_SECONDS_PER_LEDGER = 5;

export const SECONDS_PER_LEDGER =
  typeof process !== "undefined" && process.env?.NEXT_PUBLIC_SECONDS_PER_LEDGER
    ? Number(process.env.NEXT_PUBLIC_SECONDS_PER_LEDGER) || DEFAULT_SECONDS_PER_LEDGER
    : DEFAULT_SECONDS_PER_LEDGER;

/**
 * Resolved by the same helper the signing path uses (`config.ts`), so the
 * passphrase shown to the user / checked against Freighter in `store.tsx`
 * always matches the passphrase transactions are signed with (#667).
 */
export const NETWORK_PASSPHRASE = getNetworkPassphrase();

export const STELLAR_RPC_URL =
  (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_STELLAR_RPC_URL) ||
  "https://soroban-testnet.stellar.org";

export const VAULT_CONTRACT_ID =
  (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_VAULT_CONTRACT_ID) || "";

export const STREAM_CONTRACT_ID =
  (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_STREAM_CONTRACT_ID) || "";

export const DCA_CONTRACT_ID =
  (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_DCA_CONTRACT_ID) || "";
