/**
 * One suite, run against both implementations of `CatalogModel`.
 *
 * As with History, the live side is seeded from the very fixtures the mock answers from, so
 * "both agree" is a claim about the same data rather than a coincidence between two.
 *
 * What is deliberately NOT asserted: retired categories, empty categories, and anything a
 * mutation changes. The fixtures are a fixed picture of a state and have no notion of any of it —
 * asserting it would mean weakening the contract to what the weaker side can manage, which is the
 * failure mode this whole structure exists to avoid. Those belong in live-only tests.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { seedCatalogFixture, type FixtureItem, type FixtureBundle } from '../testing/fixtureSeed';
import { clearStrandHost } from '../sereus/host';
import { createLiveModel, createMockModel } from './index';
import type { CatalogModel } from './catalog';
import happy from '../../../../mock/data/configure-catalog.happy.json';

/** A live catalog holding exactly what the `happy` fixtures describe. */
async function liveFromFixtures(): Promise<CatalogModel> {
  await seedCatalogFixture(happy);
  return createLiveModel().catalog;
}

async function mockCatalog(): Promise<CatalogModel> {
  return createMockModel(() => 'happy').catalog;
}

beforeEach(() => { clearStrandHost(); });

describe.each([
  ['mock', mockCatalog],
  ['live', liveFromFixtures],
])('CatalogModel contract — %s', (_name, build) => {
  it('lists every item the fixtures describe', async () => {
    const model = await build();
    const { items } = await model.overview();
    expect(items).toHaveLength(((happy.items ?? []) as FixtureItem[]).length);
  });

  it('gives every item a type and a category', async () => {
    const model = await build();
    for (const item of (await model.overview()).items) {
      expect(item.type).toBeTruthy();
      expect(item.category).toBeTruthy();
    }
  });

  it('lists the same types `overview` reports', async () => {
    // `types()` exists so the item and bundle editors need not read the whole catalog. If it ever
    // answered differently from `overview`, a Type would be pickable in one place and not another.
    const model = await build();
    expect([...await model.types()].sort()).toEqual([...(await model.overview()).types].sort());
  });

  it('reports the types actually in use', async () => {
    const model = await build();
    const expected = new Set(((happy.items ?? []) as FixtureItem[]).map((i) => i.type));
    for (const b of (happy.bundles ?? []) as FixtureBundle[]) expected.add(b.type);
    expect(new Set((await model.overview()).types)).toEqual(expected);
  });

  it('counts a bundle by the items it names', async () => {
    const model = await build();
    for (const b of (await model.overview()).bundles) {
      expect(b.itemCount).toBe(b.itemIds.length);
    }
  });

  it('lists every bundle the fixtures describe', async () => {
    const model = await build();
    expect((await model.overview()).bundles).toHaveLength(((happy.bundles ?? []) as FixtureBundle[]).length);
  });

  it('counts a type’s categories from the items in them', async () => {
    const model = await build();
    const type = (await model.overview()).types[0]!;
    const expected = new Map<string, number>();
    for (const it of ((happy.items ?? []) as FixtureItem[]).filter((i) => i.type === type)) {
      expected.set(it.category, (expected.get(it.category) ?? 0) + 1);
    }
    const got = new Map((await model.categories(type)).map((c) => [c.name, c.itemCount]));
    expect(got).toEqual(expected);
  });

  it('orders categories by name', async () => {
    const model = await build();
    const type = (await model.overview()).types[0]!;
    const names = (await model.categories(type)).map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it('gives no categories for a type that does not exist', async () => {
    const model = await build();
    expect(await model.categories('No Such Type')).toEqual([]);
  });
});
