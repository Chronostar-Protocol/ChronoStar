/**
 * Tests for the contract minimum stream duration in the create form (#671).
 *
 * The recurring-stream contract rejects `duration_ledgers < 60`
 * (`MinimumDurationIs60Ledgers`), so the form must reject shorter durations
 * inline and block submission, while valid durations still submit.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreateStreamPage from './stream/new/page';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  searchParams: new URLSearchParams(),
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

vi.mock('@/lib/contracts', () => ({
  createStreamTx: mocks.createStreamTx,
}));

function fillForm(duration: string) {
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
    target: { value: duration },
  });
}

describe('create stream minimum duration (#671)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchParams = new URLSearchParams();
  });

  afterEach(cleanup);

  it('rejects a duration below 60 ledgers inline and blocks submission', async () => {
    render(<CreateStreamPage />);
    fillForm('59');

    fireEvent.click(screen.getByRole('button', { name: /Create Stream/i }));

    expect(
      await screen.findByText('Duration must be at least 60 ledgers (contract minimum)'),
    ).toBeTruthy();
    expect(mocks.createStreamTx).not.toHaveBeenCalled();
  });

  it('submits a duration at the 60-ledger contract minimum', async () => {
    mocks.createStreamTx.mockResolvedValue({ hash: 'ab'.repeat(32) });

    render(<CreateStreamPage />);
    fillForm('60');

    fireEvent.click(screen.getByRole('button', { name: /Create Stream/i }));

    await waitFor(() => {
      expect(mocks.createStreamTx).toHaveBeenCalledTimes(1);
    });
    expect(mocks.createStreamTx).toHaveBeenCalledWith(
      'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
      expect.objectContaining({ durationLedgers: '60' }),
    );
    expect(
      screen.queryByText('Duration must be at least 60 ledgers (contract minimum)'),
    ).toBeNull();
  });
});
