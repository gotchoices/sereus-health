import { describe, expect, it } from 'vitest';
import { captureUtcOffsetMinutes } from '@serfab/health-core/util';
import { entryTime } from './time';

describe('entryTime', () => {
  it('groups an entry under the day where it was made, not where it is viewed', () => {
    // 23:30 UTC logged in Tokyo (UTC+9) was the next morning there.
    expect(entryTime('2025-11-29T23:30:00Z', 540).dayKey).toBe('2025-11-30');
    // The same instant logged in New York (UTC-5) was still the 29th.
    expect(entryTime('2025-11-29T23:30:00Z', -300).dayKey).toBe('2025-11-29');
  });

  it('shows a zone hint only when the entry was made in another zone than the viewer’s', () => {
    const ts = '2025-11-29T12:00:00Z';
    const here = captureUtcOffsetMinutes(ts)!;
    expect(entryTime(ts, here).zoneHint).toBeUndefined();
    expect(entryTime(ts, here + 60).zoneHint).toMatch(/^UTC/);
  });

  it('falls back to the viewer’s zone, with no hint, when no offset was recorded', () => {
    const t = entryTime('2025-11-29T12:00:00Z');
    expect(t.zoneHint).toBeUndefined();
    expect(t.time.length).toBeGreaterThan(0);
  });
});
