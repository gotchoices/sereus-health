/**
 * One suite, run against both implementations of `EntryEditorModel`.
 *
 * The contract is written around what the one consumer actually reads. `screens/EditEntry.tsx`
 * takes `type`, `timestamp`, `comment` and `items` off the draft and nothing else, so those are
 * what both implementations have to agree about. Writing it that way immediately showed that they
 * did not: the mock filled a `title` and a flat quantifier list that the live editor always left
 * empty, and carried no `items` at all — so driving Edit Entry into `happy` rendered an entry with
 * none of its items. The dead fields are gone and the fixture carries items now.
 *
 * Not contracted: the pickers (`itemsForType`, `categoriesForTypeName`, `bundleItemIds`). The
 * fixtures hold no catalog to pick from, so the mock answers empty by design; asserting that would
 * weaken the contract to what the weaker side can manage.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost } from '../sereus/host';
import { createLogEntry } from '../db/logEntries';
import { createLiveModel, createMockModel } from './index';
import type { EntryEditorModel, HydratedItem } from './entryEditor';
import entryHappy from '../../../../mock/data/edit-entry.happy.json';

const fixture = entryHappy as unknown as {
  type: string;
  timestamp: string;
  comment: string;
  items: HydratedItem[];
};

/** The id the live entry gets; the mock answers for whatever id it is asked about. */
let liveEntryId = '1';

/**
 * A live editor over a database holding exactly the entry the fixture describes — the same
 * catalog names, the same quantifier value.
 */
async function liveFromFixture(): Promise<EntryEditorModel> {
  const db = await openMemoryDatabase();
  await db.exec('insert into types (id, name, display_order) values (?, ?, ?)', ['t1', fixture.type, 1]);
  await db.exec('insert into categories (id, type_id, name) values (?, ?, ?)', ['c1', 't1', 'Eating']);
  for (const item of fixture.items) {
    await db.exec('insert into items (id, category_id, name) values (?, ?, ?)', [item.id, 'c1', item.name]);
    for (const q of item.quantifiers) {
      await db.exec(
        'insert into item_quantifiers (id, item_id, name, min_value, max_value, units) values (?, ?, ?, ?, ?, ?)',
        [q.id, item.id, q.name, q.minValue, q.maxValue, q.units],
      );
    }
  }

  liveEntryId = await createLogEntry({
    timestamp: fixture.timestamp,
    typeId: 't1',
    comment: fixture.comment,
    items: fixture.items.map((item) => ({
      itemId: item.id,
      sourceBundleId: null,
      quantifiers: item.quantifiers
        .filter((q) => q.value != null)
        .map((q) => ({ quantifierId: q.id, value: q.value as number })),
    })),
  });
  return createLiveModel().entryEditor;
}

async function mockEditor(): Promise<EntryEditorModel> {
  liveEntryId = '1';
  return createMockModel(() => 'happy').entryEditor;
}

beforeEach(() => { clearStrandHost(); });

describe.each([
  ['mock', mockEditor],
  ['live', liveFromFixture],
])('EntryEditorModel contract — %s', (_name, build) => {
  it('loads the entry in the mode it was asked for', async () => {
    const draft = await (await build()).load('edit', liveEntryId);
    expect(draft.mode).toBe('edit');
  });

  it('gives the entry its type and comment', async () => {
    const draft = await (await build()).load('edit', liveEntryId);
    expect(draft.type).toBe(fixture.type);
    expect(draft.comment).toBe(fixture.comment);
  });

  it('carries every item on the entry — the field the screen renders from', async () => {
    const draft = await (await build()).load('edit', liveEntryId);
    expect(draft.items?.map((i) => i.id).sort()).toEqual(fixture.items.map((i) => i.id).sort());
  });

  it('names each item and its category', async () => {
    const draft = await (await build()).load('edit', liveEntryId);
    for (const item of draft.items ?? []) {
      expect(item.name).toBeTruthy();
      expect(item.categoryName).toBe('Eating');
    }
  });

  it('keeps a recorded quantifier value with its item', async () => {
    const draft = await (await build()).load('edit', liveEntryId);
    const omelette = draft.items?.find((i) => i.id === 'item-omelette');
    const portion = omelette?.quantifiers.find((q) => q.id === 'q-portion');
    expect(portion?.value).toBe(2);
    expect(portion?.units).toBe('plates');
  });

  it('leaves an item with no recorded value carrying no value', async () => {
    const draft = await (await build()).load('edit', liveEntryId);
    const toast = draft.items?.find((i) => i.id === 'item-toast');
    expect(toast?.quantifiers.every((q) => q.value == null)).toBe(true);
  });

  it('gives a clone a fresh timestamp but the same content', async () => {
    const model = await build();
    const draft = await model.load('clone', liveEntryId);
    expect(draft.timestamp).not.toBe(fixture.timestamp);
    expect(draft.type).toBe(fixture.type);
    expect(draft.items?.map((i) => i.id).sort()).toEqual(fixture.items.map((i) => i.id).sort());
  });

  it('starts a new entry empty, with no entry to read', async () => {
    const draft = await (await build()).load('new');
    expect(draft.type).toBe('');
    expect(draft.comment).toBe('');
    expect(draft.items ?? []).toEqual([]);
  });

  it('reports the types in use', async () => {
    const stats = await (await build()).typeStats();
    expect(stats.length).toBeGreaterThan(0);
    for (const row of stats) {
      expect(row.id).toBeTruthy();
      expect(row.name).toBeTruthy();
    }
  });
});
