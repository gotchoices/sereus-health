/** Moved with `entryDraft.ts` from the phone app (apps/mobile/test/unit/sync.test.ts). */
import { describe, expect, it } from 'vitest';
import { toSaveItems } from './entryDraft';

describe('toSaveItems', () => {
  it('expands bundles and merges an item added both ways, keeping its quantifiers', () => {
    const items = toSaveItems(
      [
        { id: 'bundle1', isBundle: true, values: {} },
        { id: 'itemA', isBundle: false, values: { q1: 3 } },
      ],
      new Map([['bundle1', ['itemA', 'itemB']]]),
    );
    expect(items).toEqual([
      { itemId: 'itemA', sourceBundleId: null, quantifiers: [{ quantifierId: 'q1', value: 3 }] },
      { itemId: 'itemB', sourceBundleId: 'bundle1', quantifiers: [] },
    ]);
  });
});

