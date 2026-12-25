/**
 * How History shows when an entry happened (design/generated/web/screens/LogHistory.md → Time).
 *
 * In the zone the entry was made in, so a lunch logged in Paris still reads as lunchtime after you
 * fly home; in the viewer's zone only when no offset was recorded. The arithmetic is the core's
 * (`originatingWallClock`), shared with the phone; formatting is this app's.
 */
import { captureUtcOffsetMinutes, formatUtcOffset, originatingWallClock } from '@serfab/health-core/util';

const IN_UTC = { timeZone: 'UTC' } as const;
const timeOf = (zone: object) => new Intl.DateTimeFormat(undefined, { ...zone, hour: 'numeric', minute: '2-digit' });
const dayOf = (zone: object) =>
  new Intl.DateTimeFormat(undefined, { ...zone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

const originatingTime = timeOf(IN_UTC);
const originatingDay = dayOf(IN_UTC);
const viewerTime = timeOf({});
const viewerDay = dayOf({});

export interface EntryTime {
  /** "12:00 PM" */
  time: string;
  /** "Saturday, November 29, 2025" — the day header. */
  day: string;
  /** "2025-11-29" — groups entries under one header. */
  dayKey: string;
  /** "UTC+1", only when the entry was made in a zone other than the viewer's. */
  zoneHint?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function entryTime(timestamp: string, offsetMinutes?: number | null): EntryTime {
  if (offsetMinutes == null) {
    const d = new Date(timestamp);
    return {
      time: viewerTime.format(d),
      day: viewerDay.format(d),
      dayKey: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    };
  }
  const wall = originatingWallClock(timestamp, offsetMinutes);
  const viewerOffset = captureUtcOffsetMinutes(timestamp);
  return {
    time: originatingTime.format(wall),
    day: originatingDay.format(wall),
    dayKey: wall.toISOString().slice(0, 10),
    zoneHint: viewerOffset === offsetMinutes ? undefined : formatUtcOffset(offsetMinutes),
  };
}
