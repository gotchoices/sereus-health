/**
 * `CatalogModel` from the design fixtures.
 *
 * The fixtures have no types table and no categories table — they are a flat list of items with a
 * `type` and a `category` string — so types and categories are derived from the items. That is
 * stated here rather than hidden: it is why `contract.test.ts` asserts what both sides must agree
 * on (the types in use, categories with their counts) and not what only the database knows
 * (retired categories, empty ones).
 *
 * Mutations do nothing. Fixtures are a fixed picture of a state, not a store — a screen driven
 * into `happy` to be photographed must not be able to edit its way out of it.
 */
import empty from '../../../../../mock/data/configure-catalog.empty.json';
import happy from '../../../../../mock/data/configure-catalog.happy.json';
import type { CategoryRow } from '../../db/catalog';
import type { CatalogModel, CatalogOverview, CatalogType } from '../catalog';
import type { Variant } from './logHistory';

interface FixtureItem { id: string; name: string; type: string; category: string }
interface FixtureBundle { id: string; name: string; type: string; itemIds?: string[] }
interface Fixture { items?: FixtureItem[]; bundles?: FixtureBundle[] }

class MockError extends Error {
  constructor() {
    super('mock:error');
    this.name = 'MockError';
  }
}

export function createMockCatalog(variant: () => Variant): CatalogModel {
  const fixture = (): Fixture => {
    const v = variant();
    if (v === 'error') throw new MockError();
    return (v === 'empty' ? empty : happy) as Fixture;
  };

  return {
    async overview(): Promise<CatalogOverview> {
      const raw = fixture();
      const items = (raw.items ?? []).map((it) => ({
        id: it.id,
        name: it.name,
        type: it.type,
        category: it.category,
        hasQuantifiers: false,
      }));
      const bundles = (raw.bundles ?? []).map((b) => ({
        id: b.id,
        name: b.name,
        type: b.type,
        itemIds: b.itemIds ?? [],
        itemCount: (b.itemIds ?? []).length,
      }));
      const types = new Set<CatalogType>();
      for (const it of items) types.add(it.type);
      for (const b of bundles) types.add(b.type);
      return { types: Array.from(types), items, bundles };
    },

    async categories(typeName: string): Promise<CategoryRow[]> {
      const counts = new Map<string, number>();
      for (const it of fixture().items ?? []) {
        if (it.type !== typeName) continue;
        counts.set(it.category, (counts.get(it.category) ?? 0) + 1);
      }
      return Array.from(counts.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, itemCount]) => ({ id: `mock-cat-${typeName}-${name}`, name, itemCount, retired: false }));
    },

    async createCategory(): Promise<void> {},
    async renameCategory(): Promise<void> {},
    async setCategoryRetired(): Promise<void> {},
    async deleteCategory(): Promise<void> {},
  };
}
