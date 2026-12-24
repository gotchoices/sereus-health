/**
 * The lane every database write runs through.
 *
 * Thirty-eight lines holding the one invariant that keeps background saves from interleaving
 * inside each other's `BEGIN … COMMIT`, and nothing exercised it. Its failure mode is also the
 * worst kind to find later: not an error, but two transactions shuffled together on a phone, under
 * timing nobody can reproduce on request.
 *
 * The cases below are the properties the comment in `writeLane.ts` promises — one at a time, in
 * submission order, and a failure does not wedge the lane.
 */
import { describe, expect, it } from 'vitest';
import { withWrite, writeInProgress } from './writeLane';

/** Resolve after `ms`, so a later-submitted short write could overtake a longer earlier one. */
const after = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('withWrite', () => {
  it('returns what the write returned', async () => {
    expect(await withWrite(async () => 'done')).toBe('done');
  });

  it('runs writes one at a time', async () => {
    const events: string[] = [];
    const slow = withWrite(async () => {
      events.push('a:start');
      await after(20);
      events.push('a:end');
    });
    const fast = withWrite(async () => {
      events.push('b:start');
      events.push('b:end');
    });
    await Promise.all([slow, fast]);
    // The point: no 'b' between 'a:start' and 'a:end', however much quicker b is.
    expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
  });

  it('keeps submission order even when a later write is far quicker', async () => {
    const order: number[] = [];
    const writes = [30, 1, 1, 20].map((ms, i) =>
      withWrite(async () => { await after(ms); order.push(i); }),
    );
    await Promise.all(writes);
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it('rejects with the write’s own error', async () => {
    const boom = new Error('write failed');
    await expect(withWrite(async () => { throw boom; })).rejects.toBe(boom);
  });

  it('does not wedge the lane when a write fails', async () => {
    // A rejection that was allowed to become the lane's tail would stop every later write.
    await expect(withWrite(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await withWrite(async () => 'still works')).toBe('still works');
  });

  it('lets a later write run after an earlier one failed, in order', async () => {
    const order: string[] = [];
    const failing = withWrite(async () => { order.push('a'); throw new Error('boom'); });
    const following = withWrite(async () => { order.push('b'); });
    await expect(failing).rejects.toThrow('boom');
    await following;
    expect(order).toEqual(['a', 'b']);
  });

  it('reports a write in progress only while one is running', async () => {
    expect(writeInProgress()).toBe(false);
    let during = false;
    await withWrite(async () => { during = writeInProgress(); });
    expect(during).toBe(true);
    expect(writeInProgress()).toBe(false);
  });

  it('reports no write in progress once a failed one has settled', async () => {
    await expect(withWrite(async () => { throw new Error('boom'); })).rejects.toThrow();
    expect(writeInProgress()).toBe(false);
  });
});
