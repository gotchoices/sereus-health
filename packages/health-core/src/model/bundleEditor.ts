/**
 * Building the bundle editor's state from a catalog overview.
 *
 * Pure, and deliberately not a model area of its own: the editor is a *view* of the catalog, so
 * both implementations would otherwise have had an identical `bundleEditor` that only differed in
 * where the overview came from. Expressed once here, it is also unit-testable with no database and
 * no fixtures — just an overview object.
 */
import type {
  AvailableItem,
  BundleEdit,
  BundleMemberEdit,
  CatalogOverview,
  CatalogType,
} from './catalog';

export function buildBundleEditor(
  overview: CatalogOverview,
  params: { bundleId?: string; type?: CatalogType },
): { bundle: BundleEdit; availableItems: AvailableItem[] } {
  const editing = Boolean(params.bundleId);
  const existing = params.bundleId ? overview.bundles.find((b) => b.id === params.bundleId) : undefined;
  const type: CatalogType = (editing ? existing?.type : undefined) ?? params.type ?? 'Activity';

  const availableItems: AvailableItem[] = overview.items
    .filter((it) => it.type === type)
    .map((it) => ({ id: it.id, name: it.name, category: it.category, type: it.type }));

  const byId = new Map(availableItems.map((it) => [it.id, it]));
  const items: BundleMemberEdit[] = (existing?.itemIds ?? []).map((itemId, displayOrder) => {
    const it = byId.get(itemId);
    return {
      itemId,
      // An id with no item behind it still shows, as itself: a member whose item was hard-deleted
      // must not silently vanish from the bundle the user is looking at.
      itemName: it?.name ?? itemId,
      categoryName: it?.category ?? '',
      displayOrder,
    };
  });

  const bundle: BundleEdit = editing
    ? { id: existing?.id ?? params.bundleId, name: existing?.name ?? '', type, items }
    : { name: '', type, items: [] };

  return { bundle, availableItems };
}
