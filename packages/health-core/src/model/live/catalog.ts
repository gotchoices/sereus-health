/** `CatalogModel` over the database. */
import { ready } from '../../sereus/host';
import {
  createCategory,
  createType,
  deleteCategory,
  getAllCatalogBundles,
  getAllCatalogItems,
  getCategoriesForType,
  getCategoriesWithCounts,
  getItemDetail,
  getTypes,
  renameCategory,
  setCategoryRetired,
  upsertBundle,
  upsertItem,
  type CategoryRow,
} from '../../db/catalog';
import { buildBundleEditor } from '../bundleEditor';
import type {
  BundleEdit,
  CatalogModel,
  CatalogOverview,
  CatalogType,
  CategoryOption,
  ItemEdit,
} from '../catalog';

export function createLiveCatalog(): CatalogModel {
  return {
    async overview(): Promise<CatalogOverview> {
      await ready();
      const [types, items, bundles] = await Promise.all([
        getTypes(),
        getAllCatalogItems(),
        getAllCatalogBundles(),
      ]);
      return {
        types,
        items: items.map((it) => ({
          id: it.id,
          name: it.name,
          type: it.type,
          category: it.category,
          hasQuantifiers: false, // TODO: query item_quantifiers
        })),
        bundles: bundles.map((b) => ({
          id: b.id,
          name: b.name,
          type: b.type,
          itemIds: b.itemIds,
          itemCount: b.itemIds.length,
        })),
      };
    },

    async categories(typeName: string): Promise<CategoryRow[]> {
      await ready();
      return getCategoriesWithCounts(typeName);
    },

    async itemEditor(
      params: { itemId?: string; type?: CatalogType },
    ): Promise<{ item: ItemEdit; categories: CategoryOption[] }> {
      await ready();
      const blank = (type: CatalogType): ItemEdit =>
        ({ name: '', description: '', type, category: '', quantifiers: [] });
      const options = async (typeName: string): Promise<CategoryOption[]> =>
        (await getCategoriesForType(typeName)).map((c) => ({ id: c.name, name: c.name }));

      if (!params.itemId) {
        const type = params.type ?? 'Activity';
        return { item: blank(type), categories: await options(String(type)) };
      }

      const existing = await getItemDetail(params.itemId);
      if (!existing) throw new Error('not found');
      return {
        item: {
          id: existing.id,
          name: existing.name,
          description: existing.description ?? '',
          type: existing.type,
          category: existing.category,
          quantifiers: (existing.quantifiers ?? []).map((q) => ({
            id: q.id,
            name: q.name,
            minValue: q.minValue ?? undefined,
            maxValue: q.maxValue ?? undefined,
            units: q.units ?? undefined,
          })),
        },
        categories: await options(existing.type),
      };
    },

    async saveItem(item: ItemEdit): Promise<{ id: string }> {
      await ready();
      const id = await upsertItem({
        id: item.id,
        name: item.name.trim(),
        description: item.description ?? null,
        typeName: String(item.type),
        categoryName: item.category.trim(),
        quantifiers: (item.quantifiers ?? []).map((q) => ({
          id: q.id,
          name: q.name.trim(),
          minValue: q.minValue,
          maxValue: q.maxValue,
          units: q.units,
        })),
      });
      return { id };
    },

    async bundleEditor(params: { bundleId?: string; type?: CatalogType }) {
      return buildBundleEditor(await this.overview(), params);
    },

    async saveBundle(bundle: BundleEdit): Promise<{ id: string }> {
      await ready();
      const id = await upsertBundle({
        id: bundle.id,
        name: bundle.name.trim(),
        typeName: String(bundle.type),
        members: bundle.items
          .slice()
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((m, displayOrder) => ({ itemId: m.itemId, displayOrder })),
      });
      return { id };
    },

    async types(): Promise<CatalogType[]> {
      await ready();
      return getTypes();
    },

    async createType(name: string): Promise<void> {
      await ready();
      await createType(name);
    },

    async createCategory(typeName: string, name: string): Promise<void> {
      await ready();
      await createCategory(typeName, name);
    },

    async renameCategory(categoryId: string, newName: string): Promise<void> {
      await ready();
      await renameCategory(categoryId, newName);
    },

    async setCategoryRetired(categoryId: string, retired: boolean): Promise<void> {
      await ready();
      await setCategoryRetired(categoryId, retired);
    },

    async deleteCategory(categoryId: string): Promise<void> {
      await ready();
      await deleteCategory(categoryId);
    },
  };
}
