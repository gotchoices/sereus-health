/**
 * Timestamp storage helpers for the log (see design/specs/domain/rules.md · Time).
 *
 * Storage model:
 *   - `log_entries.timestamp` is a UTC INSTANT stored in a Quereus DATETIME
 *     column as a ZONELESS ISO-8601 string (no trailing 'Z'), because
 *     Temporal.PlainDateTime — which DATETIME validates against — rejects the
 *     'Z' designator.  The domain/UI representation stays standard ISO-8601 UTC
 *     (with 'Z'); the zoneless <-> UTC conversion happens ONLY at the DB
 *     boundary (db/logEntries.ts), so the rest of the app never sees the
 *     zoneless form.
 *   - `event_utc_offset_minutes` records the local offset in effect where/when
 *     the entry was logged, so history can be displayed in the ORIGINATING zone
 *     (not the viewer's current zone).  Convention: local = UTC + offset, so
 *     Paris in summer (UTC+2) stores +120.
 */

/** ISO-8601 UTC ('…Z') → zoneless DATETIME string for storage. */
export function toDbDatetime(isoUtc: string): string {
  return isoUtc.endsWith('Z') ? isoUtc.slice(0, -1) : isoUtc;
}

/** Zoneless DATETIME string from storage → ISO-8601 UTC ('…Z'). */
export function fromDbDatetime(stored: string): string {
  return stored.endsWith('Z') ? stored : `${stored}Z`;
}

/**
 * UTC offset (minutes to ADD to UTC to get local) in effect at `isoUtc` on this
 * device.  Positive east of UTC (Paris summer → +120).  Returns null if the
 * timestamp can't be parsed.
 */
export function captureUtcOffsetMinutes(isoUtc: string): number | null {
  // getTimezoneOffset() is positive WEST of UTC (UTC = local + offset); negate
  // so the stored value satisfies local = UTC + offset.
  const off = new Date(isoUtc).getTimezoneOffset();
  return Number.isNaN(off) ? null : -off;
}

/**
 * A Date whose **UTC** fields are the wall-clock time where the entry was made.
 *
 * Format it with `timeZone: 'UTC'` to show an entry in its originating zone on any viewer's machine:
 * `Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ... }).format(originatingWallClock(t, off))`.
 * With no offset recorded, returns the instant unchanged, and the caller should then format in the
 * viewer's own zone instead.
 */
export function originatingWallClock(isoUtc: string, offsetMinutes: number | null | undefined): Date {
  const instant = new Date(isoUtc);
  if (offsetMinutes == null) return instant;
  return new Date(instant.getTime() + offsetMinutes * 60_000);
}

/** `UTC+2`, `UTC−5:30`, `UTC` — the short zone hint shown beside an entry made in another zone. */
export function formatUtcOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) return 'UTC';
  const sign = offsetMinutes > 0 ? '+' : '\u2212';
  const abs = Math.abs(offsetMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}
