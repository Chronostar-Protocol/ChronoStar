import { describe, expect, it } from 'vitest';
import {
  isValidGAddress,
  isValidMAddress,
  isValidStellarAddress,
  stellarAddressError,
} from './stellarAddress';

const VALID_G = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN';
const VALID_M = 'MA7QYNF7SOWQ3GLR2BGMZEHXR6YJSHVTHZRQKZ6LPSGLCDNTBJUUP4AAAAAAAAAAAPCIBVZA';

describe('isValidGAddress', () => {
  it('accepts a well-formed G-address', () => {
    expect(isValidGAddress(VALID_G)).toBe(true);
  });

  it('rejects an M-address', () => {
    expect(isValidGAddress(VALID_M)).toBe(false);
  });

  it('rejects an address with wrong length', () => {
    expect(isValidGAddress('GABC')).toBe(false);
  });

  it('rejects an address with lowercase letters', () => {
    expect(isValidGAddress(VALID_G.toLowerCase())).toBe(false);
  });

  it('rejects an address with invalid base32 chars (0, 1, 8, 9)', () => {
    const bad = 'G' + '0'.repeat(55);
    expect(isValidGAddress(bad)).toBe(false);
  });

  it('rejects an empty string', () => {
    expect(isValidGAddress('')).toBe(false);
  });
});

describe('isValidMAddress', () => {
  it('accepts a well-formed M-address', () => {
    expect(isValidMAddress(VALID_M)).toBe(true);
  });

  it('rejects a G-address', () => {
    expect(isValidMAddress(VALID_G)).toBe(false);
  });

  it('rejects an address with wrong length', () => {
    expect(isValidMAddress('MABC')).toBe(false);
  });
});

describe('isValidStellarAddress', () => {
  it('accepts a valid G-address', () => {
    expect(isValidStellarAddress(VALID_G)).toBe(true);
  });

  it('accepts a valid M-address', () => {
    expect(isValidStellarAddress(VALID_M)).toBe(true);
  });

  it('rejects an arbitrary string', () => {
    expect(isValidStellarAddress('not-an-address')).toBe(false);
  });

  it('rejects an empty string', () => {
    expect(isValidStellarAddress('')).toBe(false);
  });
});

describe('stellarAddressError', () => {
  it('returns undefined for a valid G-address', () => {
    expect(stellarAddressError(VALID_G)).toBeUndefined();
  });

  it('returns undefined for a valid M-address', () => {
    expect(stellarAddressError(VALID_M)).toBeUndefined();
  });

  it('returns undefined for an empty string (defer to required check)', () => {
    expect(stellarAddressError('')).toBeUndefined();
  });

  it('returns an error message for a malformed address', () => {
    const msg = stellarAddressError('GBADADDRESS');
    expect(msg).toBeTruthy();
    expect(msg).toMatch(/stellar address/i);
  });
});
