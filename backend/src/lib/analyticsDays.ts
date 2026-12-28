/**
 * Buckets timestamps into the calendar days they fall on in a given IANA
 * timezone - not the server's own timezone, which is what made the old
 * analytics (and /api/sessions/stats) wrong for anyone not in the same
 * zone as the host. `Intl.DateTimeFormat` with the 'en-CA' locale formats
 * as YYYY-MM-DD directly, so no date-math library is needed for this.
 */
export function localDateKey(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    date
  );
}

/**
 * The trailing `days` calendar dates (in `timezone`) ending today, oldest
 * first. Steps back through an abstract UTC-anchored calendar (built once
 * from today's own date, then walked a day at a time in pure UTC math) -
 * not through `timezone` itself, where subtracting a fixed 24h block drifts
 * across any day that isn't exactly 24 hours long, like a DST transition.
 * A 23-hour "spring forward" day would otherwise get skipped entirely, and
 * a 25-hour "fall back" day would get counted twice.
 */
export function trailingDayKeys(days: number, timezone: string, now: Date = new Date()): string[] {
  const [year, month, day] = localDateKey(now, timezone).split('-').map(Number);
  const anchor = Date.UTC(year, month - 1, day);
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(anchor - i * 24 * 60 * 60 * 1000);
    keys.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    );
  }
  return keys;
}
