'use client';

import { useEffect, useState } from 'react';

// Date/time display, ported from design-kit/preview (sh(), ago(), now() in index.html/task.js),
// adapted to work from absolute stored timestamps instead of preview's fixed "minutes ago" seed.

function startOfDay(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Day offset of an ISO date string relative to today, e.g. -1 yesterday, 0 today, 1 tomorrow. */
export function dueOffsetDays(iso: string): number {
  const due = startOfDay(new Date(`${iso}T12:00:00`));
  const today = startOfDay(new Date());
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

/** Short calendar date, e.g. "Jun 5" - same formatting as the preview's sh(). */
export function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

/** "No date" / "Yesterday" / "Today" / "Tomorrow" / weekday / short date - same as the preview's day(). */
export function dayLabel(iso: string | null): string {
  if (iso == null) return 'No date';
  const n = dueOffsetDays(iso);
  if (n === -1) return 'Yesterday';
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('en', n > 1 && n < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
}

/** Activity-rail timestamp label: time of day if today, "Yesterday" if yesterday, else a short date. */
export function activityTimeLabel(iso: string): string {
  const at = new Date(iso);
  const now = new Date();
  if (at.toDateString() === now.toDateString()) {
    return at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return at.toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

/** <input type="date"> value for a stored ISO date, or '' for none. */
export function toDateInputValue(iso: string | null): string {
  return iso ?? '';
}

/**
 * True only after mount. activityTimeLabel() reads the real clock, which
 * can tick a minute between the server's render and the browser's first
 * one - gate it behind this so both agree on first paint, same blank cell,
 * and the real time fills in right after.
 */
export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}
