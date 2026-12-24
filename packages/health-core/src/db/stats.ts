import { getDatabase } from '../sereus/host';
import {
  BUNDLES_FOR_TYPE,
  BUNDLE_USAGE_FOR_TYPE,
  ITEMS_FOR_TYPE,
  ITEM_USAGE_FOR_TYPE,
  TYPES_WITH_USAGE,
} from './queries';

export interface TypeStat {
  id: string;
  name: string;
  usageCount: number;
}

export async function getTypeStats(): Promise<TypeStat[]> {
  const db = await getDatabase();
  const rows: any[] = [];
  for await (const r of db.eval(TYPES_WITH_USAGE)) {
    rows.push(r);
  }
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, usageCount: (r.usageCount as number) || 0 }));
}

export interface TypeItemRow {
  id: string;
  name: string;
  usageCount: number;
  isBundle: boolean;
  categoryId: string | null;
  categoryName: string | null;
}

/** Run a `SELECT key, count(*)` grouped query into a Map<key, count>. Set-based —
 *  replaces per-row scalar `(SELECT count(*) …)` subqueries, which execute once
 *  per output row (~40× slower at catalog scale; see db/bench.ts). */
async function countMap(db: Awaited<ReturnType<typeof getDatabase>>, sql: string, params: any[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for await (const r of db.eval(sql, params)) {
    if (r.id != null) m.set(r.id as string, (r.n as number) || 0);
  }
  return m;
}

/** All active items (across every category) and bundles for a Type — for the logging item picker. */
export async function getItemsForType(typeId: string): Promise<TypeItemRow[]> {
  const db = await getDatabase();

  const itemRows: any[] = [];
  for await (const r of db.eval(ITEMS_FOR_TYPE, [typeId])) {
    itemRows.push(r);
  }
  const itemUsage = await countMap(db, ITEM_USAGE_FOR_TYPE, [typeId]);

  // Bundles (flat) + usage per bundle across all entries.
  const bundleRows: any[] = [];
  for await (const r of db.eval(BUNDLES_FOR_TYPE, [typeId])) {
    bundleRows.push(r);
  }
  const bundleUsage = await countMap(db, BUNDLE_USAGE_FOR_TYPE, [typeId]);

  const combined: TypeItemRow[] = [
    ...itemRows.map((r) => ({
      id: r.itemId as string, name: r.itemName as string, usageCount: itemUsage.get(r.itemId as string) || 0,
      isBundle: false, categoryId: r.categoryId as string, categoryName: r.categoryName as string,
    })),
    ...bundleRows.map((r) => ({
      id: r.bundleId as string, name: r.bundleName as string, usageCount: bundleUsage.get(r.bundleId as string) || 0,
      isBundle: true, categoryId: null, categoryName: null,
    })),
  ];
  combined.sort((a, b) => (b.usageCount !== a.usageCount ? b.usageCount - a.usageCount : a.name.localeCompare(b.name)));
  return combined;
}



