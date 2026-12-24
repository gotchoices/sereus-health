/**
 * A live database holding exactly what the design fixtures describe.
 *
 * This is what makes a contract test a contract rather than a coincidence: the live side is seeded
 * from the very JSON the mock answers from, so "both agree" is a claim about one body of data seen
 * two ways. Shared rather than copied, because the repo already carries one lesson about
 * copy-pasted query shapes drifting from the thing they were copied from (`test/stack/bench.mjs`).
 *
 * Node-only, like `memoryDatabase`: it imports fixture JSON by relative path and is excluded from
 * the shipped tsconfig.
 */
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from './memoryDatabase';

export interface FixtureItem { id: string; name: string; type: string; category: string }
export interface FixtureBundle { id: string; name: string; type: string; itemIds?: string[] }

export interface CatalogFixture {
  items?: FixtureItem[];
  bundles?: FixtureBundle[];
}

/**
 * Open an in-memory database and fill it from a catalog fixture.
 *
 * Ids for types and categories are synthesised (`type-0`, `cat-0`, …) because the fixtures name
 * them but do not identify them; item and bundle ids are the fixture's own, so a test can assert
 * against them.
 */
export async function seedCatalogFixture(fixture: CatalogFixture): Promise<Database> {
  const db = await openMemoryDatabase();
  const items = fixture.items ?? [];
  const bundles = fixture.bundles ?? [];

  const typeIds = new Map<string, string>();
  const catIds = new Map<string, string>();

  const typeId = async (name: string): Promise<string> => {
    if (!typeIds.has(name)) {
      const id = `type-${typeIds.size}`;
      typeIds.set(name, id);
      await db.exec('insert into types (id, name, display_order) values (?, ?, ?)', [id, name, typeIds.size]);
    }
    return typeIds.get(name)!;
  };

  for (const it of items) {
    const tid = await typeId(it.type);
    const key = `${it.type}\u0000${it.category}`;
    if (!catIds.has(key)) {
      const cid = `cat-${catIds.size}`;
      catIds.set(key, cid);
      await db.exec('insert into categories (id, type_id, name) values (?, ?, ?)', [cid, tid, it.category]);
    }
    await db.exec('insert into items (id, category_id, name) values (?, ?, ?)', [it.id, catIds.get(key)!, it.name]);
  }

  for (const b of bundles) {
    const tid = await typeId(b.type);
    await db.exec('insert into bundles (id, type_id, name) values (?, ?, ?)', [b.id, tid, b.name]);
    let order = 0;
    for (const itemId of b.itemIds ?? []) {
      await db.exec(
        'insert into bundle_members (id, bundle_id, item_id, member_bundle_id, display_order) values (?, ?, ?, ?, ?)',
        [`${b.id}-${order}`, b.id, itemId, null, order],
      );
      order += 1;
    }
  }

  return db;
}
