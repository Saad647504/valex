import type { FocusSession } from '@prisma/client';

export const MIN_SAVED_SESSION_SECONDS = 30;

/**
 * Elapsed active time, in seconds, as of `now` - the session's own
 * startedAt/pausedAt timestamps and accumulated pausedMs, never a client-
 * supplied duration. If the session is currently paused, the time since it
 * was paused doesn't count (it isn't running), on top of every earlier
 * pause already folded into pausedMs.
 */
export function elapsedActiveSeconds(
  session: Pick<FocusSession, 'startedAt' | 'pausedAt' | 'pausedMs' | 'status'>,
  now: Date
): number {
  const totalMs = now.getTime() - session.startedAt.getTime();
  const pausedSoFarMs = session.pausedMs + (session.status === 'PAUSED' && session.pausedAt ? now.getTime() - session.pausedAt.getTime() : 0);
  return Math.max(0, Math.round((totalMs - pausedSoFarMs) / 1000));
}
