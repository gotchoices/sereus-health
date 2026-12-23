import { describe, expect, it } from 'vitest';
import { newUuid } from './id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('newUuid', () => {
  it('produces a well-formed v4 UUID', () => {
    expect(newUuid()).toMatch(UUID_V4);
  });

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 2000 }, () => newUuid()));
    expect(seen.size).toBe(2000);
  });

  it('sets the version and variant bits when falling back to getRandomValues', () => {
    // Hermes has no crypto.randomUUID, so the phone always takes the fallback path — the one the
    // app actually runs is the one Node would otherwise never exercise.
    const real = (globalThis as { crypto?: unknown }).crypto;
    try {
      Object.defineProperty(globalThis, 'crypto', {
        value: { getRandomValues: (a: Uint8Array) => { a.fill(0xff); return a; } },
        configurable: true,
      });
      const id = newUuid();
      expect(id).toMatch(UUID_V4);
      expect(id[14]).toBe('4');          // version
      expect('89ab').toContain(id[19]);  // variant
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: real, configurable: true });
    }
  });
});
