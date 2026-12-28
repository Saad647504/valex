import { describe, expect, it } from 'vitest';
import { elapsedActiveSeconds } from './focusSession';

const base = { pausedMs: 0, pausedAt: null as Date | null, status: 'ACTIVE' as const };

describe('elapsedActiveSeconds', () => {
  it('counts straight wall-clock time for a session that never paused', () => {
    const startedAt = new Date('2026-01-01T00:00:00Z');
    const now = new Date('2026-01-01T00:05:00Z');
    expect(elapsedActiveSeconds({ ...base, startedAt }, now)).toBe(300);
  });

  it('excludes time already folded into pausedMs from an earlier pause/resume', () => {
    const startedAt = new Date('2026-01-01T00:00:00Z');
    const now = new Date('2026-01-01T00:10:00Z');
    // Paused for 2 of those 10 minutes at some point already accounted for.
    expect(elapsedActiveSeconds({ ...base, startedAt, pausedMs: 120_000 }, now)).toBe(480);
  });

  it('also excludes time since the session was most recently paused, if it still is', () => {
    const startedAt = new Date('2026-01-01T00:00:00Z');
    const pausedAt = new Date('2026-01-01T00:08:00Z');
    const now = new Date('2026-01-01T00:10:00Z');
    // Ran for 8 minutes, then paused 2 minutes ago and hasn't resumed -
    // those last 2 minutes don't count even though `now` has moved on.
    expect(elapsedActiveSeconds({ startedAt, pausedAt, pausedMs: 0, status: 'PAUSED' }, now)).toBe(480);
  });

  it('is immune to a sleeping computer or a late refresh - it only ever reads the clock', () => {
    const startedAt = new Date('2026-01-01T00:00:00Z');
    // The computer "slept" for hours; a refresh calls this hours later.
    const now = new Date('2026-01-01T05:00:00Z');
    expect(elapsedActiveSeconds({ ...base, startedAt }, now)).toBe(5 * 60 * 60);
  });
});
