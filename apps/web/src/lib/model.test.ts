/**
 * The core, loaded the way this app loads it.
 *
 * health-core has its own suite (packages/health-core). What this checks is the seam that is the web
 * app's alone: that `@serfab/health-core` resolves through the `file:` link, that its fixture imports
 * from `mock/data/` load under this app's Vite config, and that the mock model answers through it.
 */
import { describe, expect, it } from 'vitest';
import { createMockModel } from '@serfab/health-core/model';

describe('the core as this app loads it', () => {
  it('answers History from the happy fixtures', async () => {
    const entries = await createMockModel(() => 'happy').logHistory.all();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]).toHaveProperty('timestamp');
  });

  it('answers the new-user History from the empty fixtures', async () => {
    // "empty" is a first-run record, which holds a single welcome note rather than nothing at all.
    const entries = await createMockModel(() => 'empty').logHistory.all();
    expect(entries.map((e) => e.id)).toEqual(['entry-welcome']);
  });

  it('lists the catalog', async () => {
    const { items } = await createMockModel(() => 'happy').catalog.overview();
    expect(items.length).toBeGreaterThan(0);
  });
});
