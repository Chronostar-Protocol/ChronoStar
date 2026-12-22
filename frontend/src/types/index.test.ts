import { describe, it, expect } from 'vitest';
import { escapeCsvCell, dashboardSchedulesCsv, type VaultEntry, type StreamEntry, type DCAEntry } from './index';

describe('escapeCsvCell', () => {
  it('wraps a plain value in double quotes', () => {
    expect(escapeCsvCell('hello')).toBe('"hello"');
  });

  it('doubles embedded double quotes', () => {
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it('preserves commas inside the quoted cell', () => {
    expect(escapeCsvCell('a,b,c')).toBe('"a,b,c"');
  });

  it('preserves newlines inside the quoted cell', () => {
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('prefixes formula-injection characters with a single quote', () => {
    for (const char of ['=', '+', '-', '@']) {
      const result = escapeCsvCell(`${char}CMD`);
      expect(result).toBe(`"'${char}CMD"`);
    }
  });

  it('converts null and undefined to empty quoted strings', () => {
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(undefined)).toBe('""');
  });

  it('preserves large integer strings without numeric coercion', () => {
    const bigInt = '999999999999999999999';
    expect(escapeCsvCell(bigInt)).toBe(`"${bigInt}"`);
  });
});

// Minimal fixture factories
function vault(overrides: Partial<VaultEntry> = {}): VaultEntry {
  return {
    id: 'v1',
    owner: 'GOWNER',
    recipient: 'GRECIP',
    amount: '100',
    token: 'USDC',
    status: 'active',
    unlock_time: 0,
    ...overrides,
  } as VaultEntry;
}

function stream(overrides: Partial<StreamEntry> = {}): StreamEntry {
  return {
    id: 's1',
    owner: 'GOWNER',
    recipient: 'GRECIP',
    rate: '10',
    total_amount: '1000',
    token: 'XLM',
    status: 'active',
    start: 0,
    end: 100,
    ...overrides,
  } as StreamEntry;
}

function dca(overrides: Partial<DCAEntry> = {}): DCAEntry {
  return {
    id: 'd1',
    owner: 'GOWNER',
    swap_receiver: 'GRECIP',
    amount_in: '50',
    total_budget: '500',
    token_in: 'XLM',
    token_out: 'USDC',
    status: 'active',
    interval: 100,
    ...overrides,
  } as DCAEntry;
}

describe('dashboardSchedulesCsv', () => {
  it('returns only the header row when all arrays are empty', () => {
    const csv = dashboardSchedulesCsv([], [], []);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"type"');
    expect(lines[0]).toContain('"id"');
  });

  it('produces one data row for a single vault', () => {
    const csv = dashboardSchedulesCsv([vault()], [], []);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"vault"');
    expect(lines[1]).toContain('"v1"');
    expect(lines[1]).toContain('"100"');
  });

  it('produces one data row for a single stream', () => {
    const csv = dashboardSchedulesCsv([], [stream()], []);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"stream"');
    expect(lines[1]).toContain('"1000"');
  });

  it('produces one data row for a single DCA', () => {
    const csv = dashboardSchedulesCsv([], [], [dca()]);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"dca"');
    expect(lines[1]).toContain('"500"');
  });

  it('outputs vaults before streams before DCAs', () => {
    const csv = dashboardSchedulesCsv([vault()], [stream()], [dca()]);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(4); // header + 3 data rows
    expect(lines[1]).toContain('"vault"');
    expect(lines[2]).toContain('"stream"');
    expect(lines[3]).toContain('"dca"');
  });

  it('handles multi-row result sets preserving order', () => {
    const vaults = [vault({ id: 'v1' }), vault({ id: 'v2' }), vault({ id: 'v3' })];
    const csv = dashboardSchedulesCsv(vaults, [], []);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('"v1"');
    expect(lines[2]).toContain('"v2"');
    expect(lines[3]).toContain('"v3"');
  });

  it('escapes values that contain commas or quotes', () => {
    const csv = dashboardSchedulesCsv(
      [vault({ id: 'v,"tricky"', amount: '999999999999999999' })],
      [],
      [],
    );
    // The row must still parse as exactly 6 fields per CSV rules
    expect(csv).toContain('"v,""tricky"""');
    // Large amount must not be coerced to scientific notation
    expect(csv).toContain('"999999999999999999"');
  });

  it('uses CRLF line endings', () => {
    const csv = dashboardSchedulesCsv([vault()], [], []);
    expect(csv).toContain('\r\n');
    expect(csv).not.toMatch(/(?<!\r)\n/);
  });
});
