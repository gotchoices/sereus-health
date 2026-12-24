/**
 * The catalog, through the app model (`@serfab/health-core/model`).
 *
 * As with `logHistory`, the mock/live branch that used to open every function here now lives in
 * the core as two implementations of one interface, chosen once in `src/db/index.ts` and held to
 * one contract by `model/catalog.contract.test.ts`.
 *
 * A thin delegation so screens keep their imports; they can move to `healthModel().catalog`
 * whenever next touched.
 */
import {
  healthModel,
  type CatalogBundle,
  type CatalogItem,
  type CatalogOverview,
  type CatalogType,
  type CategoryRow,
} from '@serfab/health-core/model';

export type { CatalogBundle, CatalogItem, CatalogType, CategoryRow };

export const getConfigureCatalog = (): Promise<CatalogOverview> => healthModel().catalog.overview();

export const getCategories = (typeName: string): Promise<CategoryRow[]> =>
  healthModel().catalog.categories(typeName);

/** Every Type in the catalog, including ones with nothing in them yet. */
export const getTypeNames = (): Promise<CatalogType[]> => healthModel().catalog.types();

export const createType = (name: string): Promise<void> =>
  healthModel().catalog.createType(name);

export const createCategory = (typeName: string, name: string): Promise<void> =>
  healthModel().catalog.createCategory(typeName, name);

export const renameCategory = (categoryId: string, newName: string): Promise<void> =>
  healthModel().catalog.renameCategory(categoryId, newName);

export const setCategoryRetired = (categoryId: string, retired: boolean): Promise<void> =>
  healthModel().catalog.setCategoryRetired(categoryId, retired);

export const deleteCategory = (categoryId: string): Promise<void> =>
  healthModel().catalog.deleteCategory(categoryId);
