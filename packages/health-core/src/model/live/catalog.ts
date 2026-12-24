/** `CatalogModel` over the database. */
import { ready } from '../../sereus/host';
import {
  createCategory,
  deleteCategory,
  getAllCatalogBundles,
  getAllCatalogItems,
  getCategoriesWithCounts,
  getTypes,
  renameCategory,
  setCategoryRetired,
  type CategoryRow,
} from '../../db/catalog';
import type { CatalogModel, CatalogOverview } from '../catalog';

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
