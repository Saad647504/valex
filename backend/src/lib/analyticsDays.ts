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

/** The trailing `days` calendar dates (in `timezone`) ending today, oldest first. */
export function trailingDayKeys(days: number, timezone: string, now: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    keys.push(localDateKey(new Date(now.getTime() - i * 24 * 60 * 60 * 1000), timezone));
  }
  return keys;
}
