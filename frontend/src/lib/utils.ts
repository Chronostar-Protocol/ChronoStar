import { SECONDS_PER_LEDGER } from "./network";

export { SECONDS_PER_LEDGER };

/**
 * Sums base-unit (stroop) amounts kept as integer strings, using BigInt end
 * to end so values above Number.MAX_SAFE_INTEGER are never rounded. Throws
 * on anything that is not an integer string; callers format the returned
 * bigint only at render time.
 */
export function sumBaseUnits(values: readonly string[]): bigint {
  let total = 0n;
  for (const value of values) {
    if (!/^-?\d+$/.test(value.trim())) {
      throw new TypeError(`Not a base-unit integer string: ${value}`);
    }
    total += BigInt(value.trim());
  }
  return total;
}

/**
 * Number of whole executions a budget covers, computed with BigInt division
 * so large budgets are not rounded by Number(...) conversion first.
 * Returns 0n when the per-execution amount is not positive.
 */
export function totalExecutions(
  totalBudget: string,
  amountPerSwap: string,
): bigint {
  const perSwap = sumBaseUnits([amountPerSwap]);
  if (perSwap <= 0n) return 0n;
  return sumBaseUnits([totalBudget]) / perSwap;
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
