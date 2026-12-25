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
});
