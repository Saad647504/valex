import { describe, expect, it } from 'vitest';
import { localDateKey, trailingDayKeys } from './analyticsDays';

describe('localDateKey', () => {
  it('buckets a UTC timestamp by the viewer\'s own timezone, not the server\'s', () => {
    // 2am UTC on Jan 2 is still 9pm Jan 1 in Toronto (UTC-5) - exactly the
    // kind of moment the old server-local-time analytics got wrong.
    const momentNearMidnightUTC = new Date('2026-01-02T02:00:00Z');
    expect(localDateKey(momentNearMidnightUTC, 'UTC')).toBe('2026-01-02');
    expect(localDateKey(momentNearMidnightUTC, 'America/Toronto')).toBe('2026-01-01');
  });

  it('can land on a different date in a timezone ahead of UTC', () => {
    const lateEveningUTC = new Date('2026-01-01T20:00:00Z');
    expect(localDateKey(lateEveningUTC, 'Asia/Tokyo')).toBe('2026-01-02');
  });
});

describe('trailingDayKeys', () => {
  it('returns exactly `days` consecutive dates ending today, oldest first', () => {
    const now = new Date('2026-01-10T12:00:00Z');
    expect(trailingDayKeys(7, 'UTC', now)).toEqual([
      '2026-01-04',
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
      '2026-01-08',
      '2026-01-09',
      '2026-01-10',
    ]);
  });

  it('stays on 5 consecutive calendar days across the America/Toronto fall-back (a 25-hour day)', () => {
    // 2026-11-01 is the Nov DST fall-back in Toronto (2am -> 1am) - a
    // fixed 24h-per-day subtraction drifts across a 25-hour day and
    // lands on the same calendar date twice.
    const now = new Date('2026-11-02T04:00:00.000Z'); // 11pm Nov 1 in Toronto
    const keys = trailingDayKeys(5, 'America/Toronto', now);
    expect(keys).toEqual(['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
    expect(new Set(keys).size).toBe(5);
  });

  it('stays on 5 consecutive calendar days across the America/Toronto spring-forward (a 23-hour day)', () => {
    // 2026-03-08 is the March DST spring-forward in Toronto (2am ->
    // 3am) - a 23-hour day that the old fixed-24h subtraction skipped
    // over entirely.
    const now = new Date('2026-03-09T04:00:00.000Z'); // midnight Mar 9 in Toronto
    const keys = trailingDayKeys(5, 'America/Toronto', now);
    expect(keys).toEqual(['2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09']);
  });
});
