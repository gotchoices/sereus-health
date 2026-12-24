/**
 * The counts behind the two pickers.
 *
 * `getTypeStats` orders EditEntry's Type chips and `getItemsForType` orders its item picker, both
 * by how often the thing has actually been logged — which is the whole reason the screens feel
 * ordered rather than alphabetical. Nothing ran either: the entry-editor contract test touches
 * `typeStats` only to assert each row has an id and a name, which would pass if every count were
 * zero.
 *
 * It also covers the set-based count maps. These were per-row scalar subqueries once, ~40× slower
 * at catalog scale (see the note in `stats.ts`); a rewrite that quietly dropped or doubled a count
 * would not have been visible.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost } from '../sereus/host';
import { createLogEntry } from './logEntries';
import { getItemsForType, getTypeStats } from './stats';

let db: Database;

/**
 * Two Types. Activity holds Rice and Toast plus a "Breakfast" bundle; Condition holds Headache.
 * Nothing is logged yet — each test logs what it needs, so the counts are its own.
 */
async function seedCatalog(): Promise<void> {
  await db.exec("insert into types (id, name, display_order) values ('t-act','Activity',1)");
  await db.exec("insert into types (id, name, display_order) values ('t-con','Condition',2)");
  await db.exec("insert into categories (id, type_id, name) values ('c-eat','t-act','Eating')");
  await db.exec("insert into categories (id, type_id, name) values ('c-pain','t-con','Pain')");
  await db.exec("insert into items (id, category_id, name) values ('i-rice','c-eat','Rice')");
  await db.exec("insert into items (id, category_id, name) values ('i-toast','c-eat','Toast')");
  await db.exec("insert into items (id, category_id, name) values ('i-head','c-pain','Headache')");
  await db.exec("insert into bundles (id, type_id, name) values ('b-break','t-act','Breakfast')");
}

/** Log `itemId` once, optionally recorded as having come from a bundle. */
async function log(typeId: string, itemId: string, sourceBundleId: string | null = null): Promise<void> {
  await createLogEntry({
    timestamp: new Date().toISOString(),
    typeId,
    comment: null,
    items: [{ itemId, sourceBundleId, quantifiers: [] }],
  });
}

const byName = (rows: Array<{ name: string }>) => rows.map((r) => r.name);

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
  await seedCatalog();
});

describe('getTypeStats', () => {
  it('lists every Type, including ones never logged', async () => {
    const stats = await getTypeStats();
    expect(byName(stats).sort()).toEqual(['Activity', 'Condition']);
  });

  it('counts entries, not items, against a Type', async () => {
    await createLogEntry({
      timestamp: new Date().toISOString(),
      typeId: 't-act',
      comment: null,
      items: [
        { itemId: 'i-rice', sourceBundleId: null, quantifiers: [] },
        { itemId: 'i-toast', sourceBundleId: null, quantifiers: [] },
      ],
    });
    const activity = (await getTypeStats()).find((t) => t.name === 'Activity');
    expect(activity?.usageCount).toBe(1);
  });

  it('gives a Type nobody has logged a count of zero, not a missing row', async () => {
    await log('t-act', 'i-rice');
    const condition = (await getTypeStats()).find((t) => t.name === 'Condition');
    expect(condition).toBeDefined();
    expect(condition?.usageCount).toBe(0);
  });

  it('puts the most-used Type first', async () => {
    await log('t-con', 'i-head');
    await log('t-con', 'i-head');
    await log('t-act', 'i-rice');
    expect(byName(await getTypeStats())).toEqual(['Condition', 'Activity']);
  });
});

describe('getItemsForType', () => {
  it('lists a Type’s items with their category, and nobody else’s', async () => {
    const rows = await getItemsForType('t-act');
    expect(byName(rows).sort()).toEqual(['Breakfast', 'Rice', 'Toast']);
    const rice = rows.find((r) => r.name === 'Rice');
    expect(rice?.categoryName).toBe('Eating');
    expect(rice?.isBundle).toBe(false);
  });

  it('includes bundles, marked as such and with no category', async () => {
    const bundle = (await getItemsForType('t-act')).find((r) => r.name === 'Breakfast');
    expect(bundle?.isBundle).toBe(true);
    expect(bundle?.categoryId).toBeNull();
    expect(bundle?.categoryName).toBeNull();
  });

  it('counts how often each item was logged', async () => {
    await log('t-act', 'i-rice');
    await log('t-act', 'i-rice');
    await log('t-act', 'i-toast');
    const rows = await getItemsForType('t-act');
    expect(rows.find((r) => r.name === 'Rice')?.usageCount).toBe(2);
    expect(rows.find((r) => r.name === 'Toast')?.usageCount).toBe(1);
  });

  it('counts a bundle by the entries that came from it', async () => {
    await log('t-act', 'i-rice', 'b-break');
    await log('t-act', 'i-toast', 'b-break');
    const bundle = (await getItemsForType('t-act')).find((r) => r.name === 'Breakfast');
    expect(bundle?.usageCount).toBe(2);
  });

  it('orders by use, then by name — items and bundles in one list', async () => {
    await log('t-act', 'i-toast');
    await log('t-act', 'i-toast');
    await log('t-act', 'i-rice', 'b-break');
    // Toast 2, Breakfast 1, Rice 1 — Breakfast before Rice on the name tiebreak.
    expect(byName(await getItemsForType('t-act'))).toEqual(['Toast', 'Breakfast', 'Rice']);
  });

  it('gives an unlogged item a zero rather than leaving it out', async () => {
    await log('t-act', 'i-rice');
    const toast = (await getItemsForType('t-act')).find((r) => r.name === 'Toast');
    expect(toast?.usageCount).toBe(0);
  });

  it('answers empty for a Type that does not exist', async () => {
    expect(await getItemsForType('t-nope')).toEqual([]);
  });
});
