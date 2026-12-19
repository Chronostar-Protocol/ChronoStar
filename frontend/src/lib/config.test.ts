import { describe, expect, it } from 'vitest';
import { validateConfig } from './config';

const VALID_CONTRACT = 'C' + 'A'.repeat(55);
const VALID_RPC = 'https://soroban-testnet.stellar.org';
const VALID_PASSPHRASE = 'Test SDF Network ; September 2015';

function base(overrides: Record<string, string> = {}) {
  return {
    vaultContractId: VALID_CONTRACT,
    streamContractId: VALID_CONTRACT,
    dcaContractId: VALID_CONTRACT,
    rpcUrl: VALID_RPC,
    networkPassphrase: VALID_PASSPHRASE,
    environment: 'testnet',
    ...overrides,
  };
}

describe('validateConfig', () => {
  it('passes with a fully configured environment', () => {
    const result = validateConfig(base());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });

  it('errors when rpcUrl is missing', () => {
    const result = validateConfig(base({ rpcUrl: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('NEXT_PUBLIC_STELLAR_RPC_URL'))).toBe(true);
  });

  it('errors when rpcUrl is not a valid URL', () => {
    const result = validateConfig(base({ rpcUrl: 'not-a-url' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('valid URL'))).toBe(true);
  });

  it('errors when networkPassphrase is empty', () => {
    const result = validateConfig(base({ networkPassphrase: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('passphrase'))).toBe(true);
  });

  it('warns when vaultContractId is missing', () => {
    const result = validateConfig(base({ vaultContractId: '' }));
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => w.includes('NEXT_PUBLIC_VAULT_CONTRACT_ID'))).toBe(true);
  });

  it('errors when vaultContractId is malformed', () => {
    const result = validateConfig(base({ vaultContractId: 'NOTACONTRACT' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('NEXT_PUBLIC_VAULT_CONTRACT_ID'))).toBe(true);
  });

  it('warns when streamContractId is missing', () => {
    const result = validateConfig(base({ streamContractId: '' }));
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => w.includes('NEXT_PUBLIC_STREAM_CONTRACT_ID'))).toBe(true);
  });

  it('errors when streamContractId is malformed', () => {
    const result = validateConfig(base({ streamContractId: 'bad' }));
    expect(result.valid).toBe(false);
  });

  it('warns when dcaContractId is missing', () => {
    const result = validateConfig(base({ dcaContractId: '' }));
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => w.includes('NEXT_PUBLIC_DCA_CONTRACT_ID'))).toBe(true);
  });

  it('errors when dcaContractId is malformed', () => {
    const result = validateConfig(base({ dcaContractId: 'bad' }));
    expect(result.valid).toBe(false);
  });

  it('accumulates multiple errors', () => {
    const result = validateConfig(base({ rpcUrl: '', networkPassphrase: '' }));
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('accumulates multiple warnings for all missing contract IDs', () => {
    const result = validateConfig(base({ vaultContractId: '', streamContractId: '', dcaContractId: '' }));
    expect(result.valid).toBe(true);
    expect(result.warnings).toHaveLength(3);
  });
});
