/**
 * The DB-boundary time conversions (`design/specs/domain/rules.md` · Time).
 *
 * These are the first tests health has been able to write for this code: it lived inside the React
 * Native app, so the only way to exercise it was on a device.
 */
import { describe, expect, it } from 'vitest';
import { captureUtcOffsetMinutes, fromDbDatetime, toDbDatetime } from './datetime';

describe('toDbDatetime / fromDbDatetime', () => {
  it('drops the Z going in and puts it back coming out', () => {
    const iso = '2026-08-11T16:12:00.000Z';
    expect(toDbDatetime(iso)).toBe('2026-08-11T16:12:00.000');
    expect(fromDbDatetime(toDbDatetime(iso))).toBe(iso);
  });

  it('round-trips every stored value unchanged', () => {
    for (const iso of [
      '2026-01-01T00:00:00.000Z',
      '2026-12-31T23:59:59.999Z',
      '1970-01-01T00:00:00.000Z',
      '2026-06-15T12:00:00Z', // no milliseconds
    ]) {
      expect(fromDbDatetime(toDbDatetime(iso))).toBe(iso);
    }
  });

  it('is idempotent — the zoneless form is what Quereus DATETIME accepts', () => {
    // Temporal.PlainDateTime rejects the 'Z' designator, so a value that reached storage with one
    // would be refused. Applying the conversion twice must not reintroduce it.
    const once = toDbDatetime('2026-08-11T16:12:00.000Z');
    expect(toDbDatetime(once)).toBe(once);
    expect(once.endsWith('Z')).toBe(false);
  });

  it('leaves an already-UTC string alone on the way out', () => {
    expect(fromDbDatetime('2026-08-11T16:12:00.000Z')).toBe('2026-08-11T16:12:00.000Z');
  });
});

describe('captureUtcOffsetMinutes', () => {
  it('states the offset as local = UTC + offset', () => {
    // The sign convention is the one thing that can silently invert: `getTimezoneOffset()` is
    // positive WEST of UTC, and the stored value must be positive EAST.
    const iso = '2026-07-15T12:00:00.000Z';
    const offset = captureUtcOffsetMinutes(iso);
    expect(offset).toBe(-new Date(iso).getTimezoneOffset());
  });

  it('reconstructs the local wall clock it was captured for', () => {
    const iso = '2026-07-15T12:00:00.000Z';
    const offset = captureUtcOffsetMinutes(iso)!;
    const local = new Date(Date.parse(iso) + offset * 60_000);
    // Rebuilding local time from the stored offset must match this machine's own rendering.
    expect(local.getUTCHours()).toBe(new Date(iso).getHours());
  });

  it('is null for a timestamp that cannot be parsed, rather than NaN', () => {
    expect(captureUtcOffsetMinutes('not a date')).toBeNull();
  });
});
