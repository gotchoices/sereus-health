/**
 * The query behind every graph.
 *
 * 118 lines carrying every graph the app draws, and until now nothing ran it: the graphs contract
 * test covers `plottableItems` and deliberately leaves `series` out, because no fixture holds
 * logged values. That left the shape decisions here — when an item becomes a value series and when
 * an occurrence one, how a label is built, what an empty range returns — resting on nothing.
 *
 * Seeded through `createLogEntry` rather than raw inserts, so the stored datetime format is the one
 * the app really writes and the range comparison is tested against it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost } from '../sereus/host';
import { createLogEntry } from './logEntries';
import { getGraphSeries } from './graphSeries';

let db: Database;

const RICE = 'item-rice';
const WALK = 'item-walk';
const Q_PORTION = 'q-portion';
const Q_CALORIES = 'q-calories';

/** A catalog with one quantified item, one twice-quantified item, and one plain one. */
async function seedCatalog(): Promise<void> {
  await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec(`insert into items (id, category_id, name) values ('${RICE}','c1','Rice')`);
  await db.exec(`insert into items (id, category_id, name) values ('${WALK}','c1','Walk')`);
  await db.exec(
    `insert into item_quantifiers (id, item_id, name, units) values ('${Q_PORTION}','${RICE}','Portion','plates')`,
  );
  await db.exec(
    `insert into item_quantifiers (id, item_id, name, units) values ('${Q_CALORIES}','${RICE}','Calories','kcal')`,
  );
}

/** One entry at `when`, carrying `items` (each with any quantifier values). */
async function entry(
  when: string,
  items: Array<{ itemId: string; quantifiers?: Array<{ quantifierId: string; value: number }> }>,
): Promise<string> {
  return createLogEntry({
    timestamp: when,
    typeId: 't1',
    comment: null,
    items: items.map((i) => ({
      itemId: i.itemId,
      sourceBundleId: null,
      quantifiers: i.quantifiers ?? [],
    })),
  });
}

const ALL = { start: '2026-01-01', end: '2026-12-31' };

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
  await seedCatalog();
});

describe('getGraphSeries', () => {
  it('asks nothing when given no items', async () => {
    expect(await getGraphSeries([], ALL)).toEqual({ series: [], tMin: 0, tMax: 0 });
  });

  it('gives an item with logged values a value series', async () => {
    await entry('2026-03-01T12:00:00.000Z', [
      { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: 2 }] },
    ]);
    const { series } = await getGraphSeries([{ id: RICE, name: 'Rice' }], ALL);
    expect(series).toHaveLength(1);
    expect(series[0].kind).toBe('value');
    expect(series[0].points.map((p) => p.v)).toEqual([2]);
  });

  it('names a single-quantifier series after the item alone', async () => {
    await entry('2026-03-01T12:00:00.000Z', [
      { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: 2 }] },
    ]);
    const { series } = await getGraphSeries([{ id: RICE, name: 'Rice' }], ALL);
    expect(series[0].label).toBe('Rice');
  });

  it('splits two quantifiers into two series, each named for its quantifier', async () => {
    await entry('2026-03-01T12:00:00.000Z', [
      {
        itemId: RICE,
        quantifiers: [
          { quantifierId: Q_PORTION, value: 2 },
          { quantifierId: Q_CALORIES, value: 300 },
        ],
      },
    ]);
    const { series } = await getGraphSeries([{ id: RICE, name: 'Rice' }], ALL);
    expect(series).toHaveLength(2);
    expect(series.map((s) => s.label).sort()).toEqual(['Rice · Calories', 'Rice · Portion']);
  });

  it('gives an item logged with no values an occurrence series of ones', async () => {
    await entry('2026-03-01T12:00:00.000Z', [{ itemId: WALK }]);
    await entry('2026-03-02T12:00:00.000Z', [{ itemId: WALK }]);
    const { series } = await getGraphSeries([{ id: WALK, name: 'Walk' }], ALL);
    expect(series).toHaveLength(1);
    expect(series[0].kind).toBe('occurrence');
    expect(series[0].points.map((p) => p.v)).toEqual([1, 1]);
    expect([series[0].min, series[0].max]).toEqual([1, 1]);
  });

  it('prefers values over occurrences: an item with any value in range is never an occurrence', async () => {
    await entry('2026-03-01T12:00:00.000Z', [{ itemId: RICE }]); // logged, no value
    await entry('2026-03-02T12:00:00.000Z', [
      { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: 5 }] },
    ]);
    const { series } = await getGraphSeries([{ id: RICE, name: 'Rice' }], ALL);
    expect(series.map((s) => s.kind)).toEqual(['value']);
    expect(series[0].points).toHaveLength(1);
  });

  it('reports min and max over the values it found', async () => {
    for (const v of [4, 1, 7]) {
      await entry(`2026-03-0${v}T12:00:00.000Z`, [
        { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: v }] },
      ]);
    }
    const { series } = await getGraphSeries([{ id: RICE, name: 'Rice' }], ALL);
    expect([series[0].min, series[0].max]).toEqual([1, 7]);
  });

  it('orders points oldest first, whatever order they were logged in', async () => {
    await entry('2026-05-01T12:00:00.000Z', [
      { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: 3 }] },
    ]);
    await entry('2026-02-01T12:00:00.000Z', [
      { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: 1 }] },
    ]);
    const { series } = await getGraphSeries([{ id: RICE, name: 'Rice' }], ALL);
    expect(series[0].points.map((p) => p.v)).toEqual([1, 3]);
  });

  it('leaves out an item with nothing in range rather than giving it an empty series', async () => {
    await entry('2026-03-01T12:00:00.000Z', [{ itemId: WALK }]);
    const { series } = await getGraphSeries(
      [{ id: WALK, name: 'Walk' }],
      { start: '2026-06-01', end: '2026-06-30' },
    );
    expect(series).toEqual([]);
  });

  it('includes both ends of the range, whole days', async () => {
    // 00:00:00 on the start day and 23:59 on the end day both count: the query widens the dates
    // to a full day each, so a graph "from the 1st to the 2nd" does not silently drop either.
    await entry('2026-04-01T00:00:00.000Z', [{ itemId: WALK }]);
    await entry('2026-04-02T23:59:00.000Z', [{ itemId: WALK }]);
    const { series } = await getGraphSeries(
      [{ id: WALK, name: 'Walk' }],
      { start: '2026-04-01', end: '2026-04-02' },
    );
    expect(series[0].points).toHaveLength(2);
  });

  it('spans tMin and tMax across every series, not just the first', async () => {
    await entry('2026-02-01T12:00:00.000Z', [
      { itemId: RICE, quantifiers: [{ quantifierId: Q_PORTION, value: 1 }] },
    ]);
    await entry('2026-08-01T12:00:00.000Z', [{ itemId: WALK }]);
    const { series, tMin, tMax } = await getGraphSeries(
      [{ id: RICE, name: 'Rice' }, { id: WALK, name: 'Walk' }],
      ALL,
    );
    expect(series).toHaveLength(2);
    expect(tMin).toBe(Date.parse('2026-02-01T12:00:00.000Z'));
    expect(tMax).toBe(Date.parse('2026-08-01T12:00:00.000Z'));
  });

  it('reads a stored zoneless timestamp as UTC', async () => {
    // The column holds the instant without a 'Z' (Temporal rejects it), so a reader that forgot to
    // add one back would place every point at the machine's local offset instead.
    await entry('2026-07-04T18:30:00.000Z', [{ itemId: WALK }]);
    const { series } = await getGraphSeries([{ id: WALK, name: 'Walk' }], ALL);
    expect(series[0].points[0].t).toBe(Date.parse('2026-07-04T18:30:00.000Z'));
  });

  it('answers a zero span rather than infinities when nothing is in range', async () => {
    await entry('2026-03-01T12:00:00.000Z', [{ itemId: WALK }]);
    const out = await getGraphSeries(
      [{ id: WALK, name: 'Walk' }],
      { start: '2026-06-01', end: '2026-06-30' },
    );
    expect(out).toEqual({ series: [], tMin: 0, tMax: 0 });
  });
});
