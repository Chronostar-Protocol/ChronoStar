/**
 * Minimum stream duration, mirroring the recurring-stream contract.
 *
 * `contract/recurring-stream/src/lib.rs` rejects `duration_ledgers < 60`
 * with `Error::MinimumDurationIs60Ledgers` in both `create_stream` and
 * `create_split_stream`. Keep this constant in sync with that check so the
 * create form can reject too-short durations inline instead of letting the
 * transaction fail on-chain.
 */
export const MIN_STREAM_DURATION_LEDGERS = 60;

/**
 * Returns an inline validation message for a stream duration field,
 * or undefined when the value is acceptable.
 *
 * Empty input returns undefined so the field's `required` validation
 * handles it (same convention as `stellarAddressError`).
 */
export function streamDurationError(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\+?\d+$/.test(trimmed)) {
    return 'Duration must be a whole number of ledgers';
  }
  if (BigInt(trimmed) < BigInt(MIN_STREAM_DURATION_LEDGERS)) {
    return `Duration must be at least ${MIN_STREAM_DURATION_LEDGERS} ledgers (contract minimum)`;
  }
  return undefined;
}
