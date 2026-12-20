/**
 * Stellar address validation helpers.
 *
 * Uses the StrKey spec: G-addresses are ED25519 public keys (56 chars),
 * M-addresses are muxed accounts (up to 69 chars). Both are base32-encoded
 * with a Stellar-specific checksum.
 *
 * We validate without importing the full stellar-sdk on every keystroke by
 * checking the prefix, length, and character set inline. The stellar-sdk's
 * StrKey.isValidEd25519PublicKey / isValidMed25519PublicKey are the
 * authoritative validators used at transaction-build time.
 */

/** Regex covering the Stellar base32 alphabet (RFC 4648, no padding). */
const BASE32_RE = /^[A-Z2-7]+$/;

/**
 * Returns true when `value` looks like a valid Stellar G-address
 * (ED25519 public key, 56 uppercase base32 characters starting with G).
 */
export function isValidGAddress(value: string): boolean {
  return value.length === 56 && value.startsWith('G') && BASE32_RE.test(value);
}

/**
 * Returns true when `value` looks like a valid Stellar M-address
 * (muxed account, starts with M, 69 characters, uppercase base32).
 */
export function isValidMAddress(value: string): boolean {
  return value.length === 69 && value.startsWith('M') && BASE32_RE.test(value);
}

/**
 * Returns true when `value` is either a valid G-address or M-address.
 * Use this for recipient fields that accept either format.
 */
export function isValidStellarAddress(value: string): boolean {
  return isValidGAddress(value) || isValidMAddress(value);
}

/**
 * Returns an inline validation message for a Stellar address field,
 * or undefined when the value is acceptable.
 */
export function stellarAddressError(value: string): string | undefined {
  if (!value) return undefined; // let required validation handle empty
  if (!isValidStellarAddress(value)) {
    return 'Enter a valid Stellar address (starts with G or M)';
  }
  return undefined;
}
