import { SECONDS_PER_LEDGER } from "./network";

export { SECONDS_PER_LEDGER };

/**
 * Estimates the ledger that will be current at `targetMs`, starting from the
 * live `currentLedger` and the configured seconds-per-ledger. Returns null —
 * the explicit fallback — when live ledger data is unavailable or the target
 * is not in the future, so callers never present a guessed ledger as real.
 */
export function estimateReleaseLedger(
  currentLedger: number | null,
  targetMs: number,
  nowMs: number,
  secondsPerLedger: number = SECONDS_PER_LEDGER,
): number | null {
  if (currentLedger === null || !Number.isInteger(currentLedger) || currentLedger < 1) {
    return null;
  }
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) return null;
  if (!(secondsPerLedger > 0)) return null;
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return null;
  return currentLedger + Math.floor(diffSec / secondsPerLedger);
}

export function ledgersToHuman(
  ledgers: number,
  secondsPerLedger: number = SECONDS_PER_LEDGER,
): string {
  if (ledgers <= 0) return "now";
  const seconds = ledgers * secondsPerLedger;
  if (seconds < 3600) return `~${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `~${(seconds / 3600).toFixed(1).replace(/\.0$/, "")} hours`;
  return `~${(seconds / 86400).toFixed(1).replace(/\.0$/, "")} days`;
}
