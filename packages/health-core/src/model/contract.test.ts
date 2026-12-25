/**
 * One suite, run against both implementations of `LogHistoryModel`.
 *
 * This is the whole reason for the interface. While health branched on `USE_QUEREUS` inside every
 * data function, the fixtures were free to describe a shape the real queries could never produce
 * and nothing would say so — the same silent drift `test/stack/bench.mjs` has with its
 * copy-pasted queries. A check that fails on the mock means the fixtures are wrong about the
 * product; a check that fails on the live model means the queries are. The pattern is taleus's
 * `packages/taleus-model/src/contract.test.ts`.
 *
 * What is NOT asserted here: anything only one side can do. The fixtures do not paginate and hold
 * no documents, so paging and document counts are tested against the live model alone
 * (`db/documents.test.ts`). Pretending otherwise would weaken the contract to whatever the weaker
 * implementation manages.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost } from '../sereus/host';
import { createLogEntry } from '../db/logEntries';
import { createLiveModel, createMockModel } from './index';
import type { LogHistoryModel } from './logHistory';
import happy from '../../../../mock/data/log-history.happy.json';

/** The fixtures as the model should render them, used to seed the live database identically. */
interface FixtureEntry {
  id: string;
  timestamp: string;
  type: string;
  items?: Array<{ id: string; name: string; category: string }>;
  comment?: string | null;
  eventUtcOffsetMinutes?: number | null;
}

let db: Database | undefined;

/**
 * A live model holding the same entries the `happy` fixtures describe.
 *
 * Seeding from the fixtures themselves is the point: it is what makes "both implementations answer
 * the same" a real claim rather than two unrelated datasets agreeing by luck.
 */
async function liveFromFixtures(): Promise<LogHistoryModel> {
  db = await openMemoryDatabase();
  const entries = happy.entries as FixtureEntry[];

  const typeIds = new Map<string, string>();
  const itemIds = new Map<string, string>();
  for (const e of entries) {
    if (!typeIds.has(e.type)) {
      const id = `type-${typeIds.size}`;
      typeIds.set(e.type, id);
      await db.exec('insert into types (id, name, display_order) values (?, ?, ?)', [id, e.type, typeIds.size]);
      await db.exec('insert into categories (id, type_id, name) values (?, ?, ?)', [`cat-${id}`, id, 'All']);
    }
    for (const it of e.items ?? []) {
      if (itemIds.has(it.name)) continue;
      const id = `item-${itemIds.size}`;
      itemIds.set(it.name, id);
      await db.exec('insert into items (id, category_id, name) values (?, ?, ?)', [id, `cat-${typeIds.get(e.type)}`, it.name]);
    }
  }

  for (const e of entries) {
    await createLogEntry({
      id: e.id,
      timestamp: e.timestamp,
      typeId: typeIds.get(e.type)!,
      comment: e.comment ?? null,
      // Explicit, including null: left out, createLogEntry would stamp this machine's own offset on
      // every entry and the live side would disagree with the fixtures it was seeded from.
      eventUtcOffsetMinutes: e.eventUtcOffsetMinutes ?? null,
      items: (e.items ?? []).map((it) => ({ itemId: itemIds.get(it.name)!, sourceBundleId: null, quantifiers: [] })),
    });
  }
  return createLiveModel().logHistory;
}

async function mockModel(): Promise<LogHistoryModel> {
  return createMockModel(() => 'happy').logHistory;
}

beforeEach(() => { clearStrandHost(); });
afterEach(() => { db = undefined; });

describe.each([
  ['mock', mockModel],
  ['live', liveFromFixtures],
])('LogHistoryModel contract — %s', (_name, build) => {
  it('returns every entry the fixtures describe', async () => {
    const model = await build();
    const all = await model.all();
    expect(all).toHaveLength((happy.entries as FixtureEntry[]).length);
  });

  it('orders entries newest first', async () => {
    const model = await build();
    const times = (await model.all()).map((e) => Date.parse(e.timestamp));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('renders items as names, never as objects', async () => {
    const model = await build();
    for (const entry of await model.all()) {
      for (const item of entry.items) expect(typeof item).toBe('string');
    }
  });

  it('omits bundles entirely when an entry has none, rather than giving an empty array', async () => {
    // History reads `bundles?.length` to decide whether to show them; `[]` and `undefined` must
    // not be used interchangeably by one side and not the other.
    const model = await build();
    for (const entry of await model.all()) {
      if (entry.bundles !== undefined) expect(entry.bundles.length).toBeGreaterThan(0);
    }
  });

  it('omits a comment entirely when there is none', async () => {
    const model = await build();
    for (const entry of await model.all()) {
      expect(entry.comment).not.toBe('');
      expect(entry.comment).not.toBeNull();
    }
  });

  it('reports the zone an entry was made in where it was recorded, and omits it otherwise', async () => {
    // History shows an entry in its originating zone. The model dropped this field entirely until
    // the web app went to use it; now both sides must carry it, and agree on which entries have it.
    const model = await build();
    const byId = new Map((await model.all()).map((e) => [e.id, e]));
    for (const f of happy.entries as FixtureEntry[]) {
      const entry = byId.get(f.id)!;
      if (f.eventUtcOffsetMinutes != null) expect(entry.eventUtcOffsetMinutes).toBe(f.eventUtcOffsetMinutes);
      else expect('eventUtcOffsetMinutes' in entry).toBe(false);
    }
    expect((happy.entries as FixtureEntry[]).some((f) => f.eventUtcOffsetMinutes != null)).toBe(true);
  });

  it('finds an entry it listed, by id', async () => {
    // The old mock returned null here unconditionally while listing the entry in `all()` — a
    // divergence no test could see, because there was no second implementation to compare with.
    const model = await build();
    const first = (await model.all())[0]!;
    const found = await model.entry(first.id);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(first.id);
  });

  it('answers null for an entry that does not exist', async () => {
    const model = await build();
    expect(await model.entry('no-such-entry')).toBeNull();
  });

  it('gives the first page without a cursor', async () => {
    const model = await build();
    const page = await model.page();
    expect(page.entries.length).toBeGreaterThan(0);
    expect(page.entries[0]!.id).toBe((await model.all())[0]!.id);
  });

  it('reports no documents when nothing is attached', async () => {
    const model = await build();
    const ids = (await model.all()).map((e) => e.id);
    expect((await model.documentCounts(ids)).size).toBe(0);
  });

  it('asks nothing when given no ids', async () => {
    const model = await build();
    expect((await model.documentCounts([])).size).toBe(0);
  });
});
