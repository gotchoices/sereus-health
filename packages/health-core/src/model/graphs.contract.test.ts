/**
 * One suite, run against both implementations of `GraphsModel`.
 *
 * Only `plottableItems` is contracted, and that is the point rather than a shortfall. The mock
 * derives it from the catalog fixtures and the live side reads it from the catalog tables, so the
 * two can drift exactly the way `getLogHistoryEntry` once did — answering differently about the
 * same data, with nothing to notice.
 *
 * `series` is deliberately left out. No fixture carries logged quantifier values, so the mock
 * answers with an empty set; contracting that would mean asserting the live side also returns
 * nothing, which weakens the contract to what the weaker side can manage.
 *
 * It therefore needs a live-only test of its own, and **does not have one**: `db/graphSeries.ts` is
 * the single query behind every graph and nothing exercises it. An earlier version of this comment
 * claimed it was "tested directly instead", which was simply untrue.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { seedCatalogFixture, type FixtureItem } from '../testing/fixtureSeed';
import { clearStrandHost } from '../sereus/host';
import { createLiveModel, createMockModel } from './index';
import type { GraphsModel } from './graphs';
import happy from '../../../../mock/data/configure-catalog.happy.json';

async function liveFromFixtures(): Promise<GraphsModel> {
  await seedCatalogFixture(happy);
  return createLiveModel().graphs;
}

async function mockGraphs(): Promise<GraphsModel> {
  return createMockModel(() => 'happy').graphs;
}

const fixtureItems = (happy.items ?? []) as FixtureItem[];

beforeEach(() => { clearStrandHost(); });

describe.each([
  ['mock', mockGraphs],
  ['live', liveFromFixtures],
])('GraphsModel contract — %s', (_name, build) => {
  it('offers every item the fixtures describe', async () => {
    const items = await (await build()).plottableItems();
    expect(items).toHaveLength(fixtureItems.length);
  });

  it('names every item it offers', async () => {
    for (const item of await (await build()).plottableItems()) {
      expect(item.id).toBeTruthy();
      expect(item.name).toBeTruthy();
    }
  });

  it('gives every item a category, because the picker groups by it', async () => {
    for (const item of await (await build()).plottableItems()) {
      expect(item.category).toBeTruthy();
    }
  });

  it('offers the same ids the catalog does', async () => {
    const items = await (await build()).plottableItems();
    expect(new Set(items.map((i) => i.id))).toEqual(new Set(fixtureItems.map((i) => i.id)));
  });

  it('offers each item once', async () => {
    const ids = (await (await build()).plottableItems()).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
