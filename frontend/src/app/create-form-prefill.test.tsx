/**
 * Tests for create-form prefill (query-param parsing) and duplicate-schedule
 * guardrails (#607).
 *
 * Covers:
 *  - Known query params are prefilled into the form when `duplicate` flag is set
 *  - Unknown / extra query params are silently ignored
 *  - Time-sensitive fields (releaseLedger, duration) are NOT copied on duplicate
 *  - The submit button is disabled while a transaction is in-flight (double-submit guard)
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreateVaultPage from './vault/new/page';
import CreateStreamPage from './stream/new/page';

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  searchParams: new URLSearchParams(),
  createVaultTx: vi.fn(),
  createStreamTx: vi.fn(),
}));

vi.mock('@/lib/store', () => ({
  useWallet: () => ({
    address: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
    isConnected: true,
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => mocks.searchParams,
}));

vi.mock('@/lib/addressBook', () => ({
  getAddressBook: () => [],
  saveAddressBookEntry: vi.fn(),
}));

vi.mock('@/lib/contracts', () => ({
  createVaultTx: mocks.createVaultTx,
  createStreamTx: mocks.createStreamTx,
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function setSearchParams(entries: Record<string, string>) {
  mocks.searchParams = new URLSearchParams(entries);
}

// ---------------------------------------------------------------------------
// Vault prefill tests
// ---------------------------------------------------------------------------

describe('vault create-form prefill (#607)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchParams = new URLSearchParams();
  });

  afterEach(cleanup);

  it('prefills recipient, token and amount from query params when duplicate flag is set', () => {
    setSearchParams({
      duplicate: '1',
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      token: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6',
      amount: '500000',
    });

    render(<CreateVaultPage />);

    expect(
      (screen.getByPlaceholderText('G...') as HTMLInputElement).value,
    ).toBe('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7');

    expect(
      (screen.getByPlaceholderText('C...') as HTMLInputElement).value,
    ).toBe('CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6');

    expect(
      (screen.getByPlaceholderText('1000000') as HTMLInputElement).value,
    ).toBe('500000');
  });

  it('does NOT prefill releaseLedger from query params (time-sensitive field)', () => {
    setSearchParams({
      duplicate: '1',
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      token: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6',
      amount: '500000',
      releaseLedger: '99999999',
    });

    render(<CreateVaultPage />);

    const ledgerInput = screen.queryByDisplayValue('99999999');
    expect(ledgerInput).toBeNull();
  });

  it('ignores unknown query params silently', () => {
    setSearchParams({
      duplicate: '1',
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      unknownParam: 'should-be-ignored',
      anotherUnknown: 'also-ignored',
    });

    render(<CreateVaultPage />);

    // Form renders without error
    expect(screen.getByRole('button', { name: /Create Vault/i })).toBeTruthy();
    // Unknown values don't appear as field values
    expect(screen.queryByDisplayValue('should-be-ignored')).toBeNull();
    expect(screen.queryByDisplayValue('also-ignored')).toBeNull();
  });

  it('does not prefill any fields when duplicate flag is absent', () => {
    setSearchParams({
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      token: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6',
    });

    render(<CreateVaultPage />);

    expect((screen.getByPlaceholderText('G...') as HTMLInputElement).value).toBe('');
    expect((screen.getByPlaceholderText('C...') as HTMLInputElement).value).toBe('');
  });

  it('disables the submit button while a transaction is in-flight (double-submit guard)', async () => {
    mocks.createVaultTx.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ hash: 'ab'.repeat(32) }), 200)),
    );

    render(<CreateVaultPage />);

    fireEvent.change(screen.getByPlaceholderText('G...'), {
      target: { value: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7' },
    });
    fireEvent.change(screen.getByPlaceholderText('C...'), {
      target: { value: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6' },
    });
    fireEvent.change(screen.getByPlaceholderText('1000000'), {
      target: { value: '100000' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. 2000000'), {
      target: { value: '5000000' },
    });

    const submitBtn = screen.getByTestId('create-vault-submit');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(submitBtn).toBeDisabled();
    });
  });
});

// ---------------------------------------------------------------------------
// Stream prefill tests
// ---------------------------------------------------------------------------

describe('stream create-form prefill (#607)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchParams = new URLSearchParams();
  });

  afterEach(cleanup);

  it('prefills recipient, token and totalAmount from query params when duplicate flag is set', () => {
    setSearchParams({
      duplicate: '1',
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      token: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6',
      totalAmount: '250000',
    });

    render(<CreateStreamPage />);

    expect(
      (screen.getByPlaceholderText('G...') as HTMLInputElement).value,
    ).toBe('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7');

    expect(
      (screen.getByPlaceholderText('C...') as HTMLInputElement).value,
    ).toBe('CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6');

    expect(
      (screen.getByPlaceholderText('1000000') as HTMLInputElement).value,
    ).toBe('250000');
  });

  it('does NOT prefill duration from query params (time-sensitive field)', () => {
    setSearchParams({
      duplicate: '1',
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      token: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6',
      totalAmount: '250000',
      duration: '1440',
    });

    render(<CreateStreamPage />);

    const durationInput = screen.queryByDisplayValue('1440');
    expect(durationInput).toBeNull();
  });

  it('ignores unknown query params silently', () => {
    setSearchParams({
      duplicate: '1',
      recipient: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
      weirdField: 'unexpected-value',
    });

    render(<CreateStreamPage />);

    expect(screen.getByRole('button', { name: /Create Stream/i })).toBeTruthy();
    expect(screen.queryByDisplayValue('unexpected-value')).toBeNull();
  });

  it('disables the submit button while a transaction is in-flight (double-submit guard)', async () => {
    mocks.createStreamTx.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ hash: 'cd'.repeat(32) }), 200)),
    );

    render(<CreateStreamPage />);

    fireEvent.change(screen.getByPlaceholderText('G...'), {
      target: { value: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7' },
    });
    fireEvent.change(screen.getByPlaceholderText('C...'), {
      target: { value: 'CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6' },
    });
    fireEvent.change(screen.getByPlaceholderText('1000000'), {
      target: { value: '250000' },
    });
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. 1440/i), {
      target: { value: '720' },
    });

    const submitBtn = screen.getByRole('button', { name: /Create Stream/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(submitBtn).toBeDisabled();
    });
  });
});
