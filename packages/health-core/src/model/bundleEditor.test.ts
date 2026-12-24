/**
 * `buildBundleEditor` is pure, so it is tested as pure: an overview object in, editor state out.
 * No database, no fixtures, no model. That is the argument for expressing it once as a function
 * rather than twice as a method on two implementations.
 */
import { describe, expect, it } from 'vitest';
import { buildBundleEditor } from './bundleEditor';
import type { CatalogOverview } from './catalog';

const overview: CatalogOverview = {
  types: ['Activity', 'Outcome'],
  items: [
    { id: 'i1', name: 'Rice', type: 'Activity', category: 'Eating', hasQuantifiers: false },
    { id: 'i2', name: 'Beans', type: 'Activity', category: 'Eating', hasQuantifiers: false },
    { id: 'i3', name: 'Headache', type: 'Outcome', category: 'Pain', hasQuantifiers: false },
  ],
  bundles: [
    { id: 'b1', name: 'Dinner', type: 'Activity', itemIds: ['i2', 'i1'], itemCount: 2 },
    { id: 'b2', name: 'Gone', type: 'Activity', itemIds: ['i1', 'deleted-item'], itemCount: 2 },
  ],
};

describe('buildBundleEditor', () => {
  it('offers only the items of the bundle’s own type', () => {
    const { availableItems } = buildBundleEditor(overview, { bundleId: 'b1' });
    expect(availableItems.map((i) => i.id)).toEqual(['i1', 'i2']);
  });

  it('takes the type from the bundle being edited, not from the caller', () => {
    // The screen passes whatever type it was showing; the bundle's own type must win, or editing
    // one from a filtered list would silently move it.
    const { bundle } = buildBundleEditor(overview, { bundleId: 'b1', type: 'Outcome' });
    expect(bundle.type).toBe('Activity');
  });

  it('keeps the membership order the bundle recorded', () => {
    const { bundle } = buildBundleEditor(overview, { bundleId: 'b1' });
    expect(bundle.items.map((m) => m.itemId)).toEqual(['i2', 'i1']);
    expect(bundle.items.map((m) => m.displayOrder)).toEqual([0, 1]);
  });

  it('resolves member names from the catalog', () => {
    const { bundle } = buildBundleEditor(overview, { bundleId: 'b1' });
    expect(bundle.items.map((m) => m.itemName)).toEqual(['Beans', 'Rice']);
  });

  it('shows a member whose item is gone, as itself', () => {
    // A hard-deleted item must not make its membership silently disappear from the bundle the
    // user is looking at — they cannot remove what they cannot see.
    const { bundle } = buildBundleEditor(overview, { bundleId: 'b2' });
    expect(bundle.items.map((m) => m.itemName)).toEqual(['Rice', 'deleted-item']);
    expect(bundle.items[1]!.categoryName).toBe('');
  });

  it('starts a new bundle blank, at the requested type', () => {
    const { bundle } = buildBundleEditor(overview, { type: 'Outcome' });
    expect(bundle.id).toBeUndefined();
    expect(bundle.name).toBe('');
    expect(bundle.items).toEqual([]);
    expect(bundle.type).toBe('Outcome');
  });

  it('falls back to Activity when no type is given at all', () => {
    expect(buildBundleEditor(overview, {}).bundle.type).toBe('Activity');
  });

  it('treats an unknown bundle id as editing something blank rather than throwing', () => {
    const { bundle } = buildBundleEditor(overview, { bundleId: 'no-such', type: 'Activity' });
    expect(bundle.id).toBe('no-such');
    expect(bundle.items).toEqual([]);
  });
});
