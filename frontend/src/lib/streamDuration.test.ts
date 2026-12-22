import { describe, expect, it } from 'vitest';
import { MIN_STREAM_DURATION_LEDGERS, streamDurationError } from './streamDuration';

describe('stream duration minimum (#671)', () => {
  it('matches the recurring-stream contract minimum of 60 ledgers', () => {
    expect(MIN_STREAM_DURATION_LEDGERS).toBe(60);
  });

  it('rejects durations below the contract minimum', () => {
    expect(streamDurationError('59')).toBe(
      'Duration must be at least 60 ledgers (contract minimum)',
    );
    expect(streamDurationError('1')).toBe(
      'Duration must be at least 60 ledgers (contract minimum)',
    );
    expect(streamDurationError('0')).toBe(
      'Duration must be at least 60 ledgers (contract minimum)',
    );
  });

  it('accepts the minimum and larger valid durations', () => {
    expect(streamDurationError('60')).toBeUndefined();
    expect(streamDurationError('1440')).toBeUndefined();
    expect(streamDurationError('4294967295')).toBeUndefined();
  });

  it('rejects negative, fractional, exponential and non-numeric input', () => {
    expect(streamDurationError('-60')).toBe('Duration must be a whole number of ledgers');
    expect(streamDurationError('59.5')).toBe('Duration must be a whole number of ledgers');
    expect(streamDurationError('1e3')).toBe('Duration must be a whole number of ledgers');
    expect(streamDurationError('abc')).toBe('Duration must be a whole number of ledgers');
  });

  it('leaves empty input to required-field validation', () => {
    expect(streamDurationError('')).toBeUndefined();
    expect(streamDurationError('   ')).toBeUndefined();
  });
});
