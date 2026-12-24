/**
 * What the Catalog screens can read and do.
 *
 * Same seam as `logHistory.ts`: screens see one `CatalogModel` and nothing behind it, and the
 * implementation is chosen once in `index.ts`.
 */
import type { CategoryRow } from '../db/catalog';

export type { CategoryRow };

export type CatalogType = 'Activity' | 'Condition' | 'Outcome' | string;

export interface CatalogItem {
  id: string;
  name: string;
  type: CatalogType;
  category: string;
  hasQuantifiers: boolean;
}

export interface CatalogBundle {
  id: string;
  name: string;
  type: CatalogType;
  itemCount: number;
  itemIds: string[];
}

export interface CatalogOverview {
  types: CatalogType[];
  items: CatalogItem[];
  bundles: CatalogBundle[];
}

export interface CatalogModel {
  /** Everything the Catalog screen lists: the types in use, every item, every bundle. */
  overview(): Promise<CatalogOverview>;

  /** Every category of a Type, including empty and retired ones, with item counts. */
  categories(typeName: string): Promise<CategoryRow[]>;

  createCategory(typeName: string, name: string): Promise<void>;
  renameCategory(categoryId: string, newName: string): Promise<void>;
  setCategoryRetired(categoryId: string, retired: boolean): Promise<void>;
  deleteCategory(categoryId: string): Promise<void>;
}
