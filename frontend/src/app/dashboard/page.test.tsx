import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from './page';

const OWNER = 'GOWNER111111111111111111111111111111111111111111111111111';
const RECIP = 'GRECIP111111111111111111111111111111111111111111111111111';

const mockVaults = [
  { id: 'v1', owner: OWNER, recipient: RECIP, amount: '100', token: 'USDC', unlock_time: 0 },
  { id: 'v2', owner: RECIP, recipient: OWNER, amount: '200', token: 'USDC', unlock_time: 0 },
];
const mockStreams = [
  { id: 's1', owner: OWNER, recipient: RECIP, rate: '10', token: 'USDC', start: 0, end: 1000 },
];
const mockDcas = [
  { id: 'd1', owner: OWNER, swap_receiver: RECIP, amount_in: '50', token_in: 'XLM', token_out: 'USDC', interval: 100 },
];

const mocks = vi.hoisted(() => ({
  getSchedules: vi.fn(),
  getStreams: vi.fn(),
  getDCA: vi.fn(),
  pushState: vi.fn(),
}));

vi.mock('@/lib/store', () => ({
  useWallet: () => ({ address: OWNER, isConnected: true }),
}));

vi.mock('@/lib/api', () => ({
  api: {
    getSchedules: mocks.getSchedules,
    getStreams: mocks.getStreams,
    getDCA: mocks.getDCA,
  },
  getApiErrorMessage: (e: unknown) => String(e),
}));

vi.mock('@/lib/i18n', () => ({
  useI18n: () => ({
    t: {
      dashboard: {
        title: 'Dashboard',
        allRoles: 'All',
        ownerRole: 'Owner',
        recipientRole: 'Recipient',
        exportCsv: 'Export CSV',
        empty: { vaults: 'No vaults', streams: 'No streams', dca: 'No DCA' },
      },
    },
  }),
}));

vi.mock('@/components/Skeleton', () => ({
  DashboardSkeleton: () => <div data-testid="skeleton" />,
}));

vi.mock('@/types', () => ({
  dashboardSchedulesCsv: () => 'csv',
}));

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSchedules.mockResolvedValue(mockVaults);
    mocks.getStreams.mockResolvedValue(mockStreams);
    mocks.getDCA.mockResolvedValue(mockDcas);

    Object.defineProperty(window, 'location', {
      writable: true,
      value: new URL('http://localhost/dashboard'),
    });
    window.history.pushState = mocks.pushState;
  });

  afterEach(cleanup);

  it('shows all entries by default (role=all)', async () => {
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    // vaults tab is default; both vaults visible
    expect(screen.getByText('Vaults')).toBeTruthy();
  });

  it('tab click updates URL via pushState', async () => {
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    fireEvent.click(screen.getByText('Streams'));
    expect(mocks.pushState).toHaveBeenCalledWith(
      { tab: 'streams' },
      '',
      expect.stringContaining('tab=streams'),
    );
  });

  it('reads tab from URL on mount', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: new URL('http://localhost/dashboard?tab=dca'),
    });
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    // DCA tab should be active — its button has the highlighted class
    const dcaBtn = screen.getByText('DCA');
    expect(dcaBtn.className).toContain('bg-accent-blue');
  });

  it('invalid ?tab= falls back to vaults', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: new URL('http://localhost/dashboard?tab=invalid'),
    });
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    const vaultsBtn = screen.getByText('Vaults');
    expect(vaultsBtn.className).toContain('bg-accent-blue');
  });

  it('popstate event syncs active tab', async () => {
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    Object.defineProperty(window, 'location', {
      writable: true,
      value: new URL('http://localhost/dashboard?tab=streams'),
    });
    fireEvent(window, new PopStateEvent('popstate', { state: { tab: 'streams' } }));
    await waitFor(() => {
      expect(screen.getByText('Streams').className).toContain('bg-accent-blue');
    });
  });

  it('owner filter shows only owner entries', async () => {
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    fireEvent.click(screen.getByText('Owner'));
    // filteredVaults should only contain v1 (owner === OWNER); count badge = 1
    const vaultsTab = screen.getByText('Vaults');
    // The count is rendered next to the tab label; check it's 1
    expect(vaultsTab.closest('button')?.textContent).toContain('1');
  });

  it('recipient filter shows only recipient entries', async () => {
    render(<DashboardPage />);
    await waitFor(() => expect(screen.queryByTestId('skeleton')).toBeNull());
    fireEvent.click(screen.getByText('Recipient'));
    // vault v2 has recipient === OWNER, so count = 1
    const vaultsTab = screen.getByText('Vaults');
    expect(vaultsTab.closest('button')?.textContent).toContain('1');
  });
});
