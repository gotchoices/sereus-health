/**
 * The counter behind every spinner.
 *
 * `track()` wraps most of what the app awaits, and the global indicator shows while the count is
 * above zero. The failure that matters is a count that never comes back down — a spinner that
 * stays on the screen for the rest of the session — and the usual cause is a rejected promise
 * whose decrement was attached to success only. That is the first thing pinned here.
 *
 * Module-level state, so each test leaves the count at zero rather than relying on order.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  beginActivity,
  endActivity,
  getPendingCount,
  subscribeActivity,
  track,
} from './activity';

afterEach(() => {
  // Any test that leaves work "in flight" would leak into the next one.
  while (getPendingCount() > 0) endActivity();
});

describe('activity', () => {
  it('starts idle', () => {
    expect(getPendingCount()).toBe(0);
  });

  it('counts overlapping work', () => {
    beginActivity();
    beginActivity();
    expect(getPendingCount()).toBe(2);
    endActivity();
    expect(getPendingCount()).toBe(1);
  });

  it('never goes below zero, however unbalanced the calls', () => {
    endActivity();
    endActivity();
    expect(getPendingCount()).toBe(0);
  });

  it('tracks a promise and returns the same value', async () => {
    expect(await track(Promise.resolve('value'))).toBe('value');
    expect(getPendingCount()).toBe(0);
  });

  it('is busy while tracked work is in flight', async () => {
    let seen = -1;
    const p = track(new Promise<void>((r) => setTimeout(r, 10)));
    seen = getPendingCount();
    await p;
    expect(seen).toBe(1);
    expect(getPendingCount()).toBe(0);
  });

  it('comes back to idle when tracked work REJECTS', async () => {
    // The spinner-forever bug: a decrement attached to success only.
    await expect(track(Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(getPendingCount()).toBe(0);
  });

  it('stays busy until the last of several tracked promises settles', async () => {
    let release!: () => void;
    const slow = track(new Promise<void>((r) => { release = r; }));
    const quick = track(Promise.resolve());
    await quick;
    expect(getPendingCount()).toBe(1);
    release();
    await slow;
    expect(getPendingCount()).toBe(0);
  });

  it('tells subscribers when the count changes', () => {
    let calls = 0;
    const off = subscribeActivity(() => { calls += 1; });
    beginActivity();
    endActivity();
    off();
    expect(calls).toBe(2);
  });

  it('stops telling a subscriber that unsubscribed', () => {
    let calls = 0;
    const off = subscribeActivity(() => { calls += 1; });
    off();
    beginActivity();
    endActivity();
    expect(calls).toBe(0);
  });
});
