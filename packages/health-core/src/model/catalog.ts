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

/** One quantifier as the item editor holds it. */
export interface QuantifierEdit {
  id?: string;
  name: string;
  minValue?: number;
  maxValue?: number;
  units?: string;
}

/** An item as the editor holds it. */
export interface ItemEdit {
  id?: string;
  name: string;
  description?: string;
  type: CatalogType;
  category: string;
  quantifiers: QuantifierEdit[];
}

export interface CategoryOption {
  id: string;
  name: string;
}

/** One member of a bundle as the editor holds it. */
export interface BundleMemberEdit {
  itemId: string;
  itemName: string;
  categoryName: string;
  displayOrder: number;
}

/** A bundle as the editor holds it. */
export interface BundleEdit {
  id?: string;
  name: string;
  type: CatalogType;
  items: BundleMemberEdit[];
}

/** An item a bundle may take, within its Type. */
export interface AvailableItem {
  id: string;
  name: string;
  category: string;
  type: CatalogType;
}

export interface CatalogModel {
  /** Everything the Catalog screen lists: the types in use, every item, every bundle. */
  overview(): Promise<CatalogOverview>;

  /**
   * Every Type, including ones with nothing in them yet.
   *
   * Separate from `overview()` because the editors need only this and `overview` reads the whole
   * catalog. A Type with no items still belongs here: it is exactly what a user who has just
   * created one is about to fill.
   */
  types(): Promise<CatalogType[]>;

  /** Every category of a Type, including empty and retired ones, with item counts. */
  categories(typeName: string): Promise<CategoryRow[]>;

  /** The item editor's starting state: the item being edited (or a blank one) and its options. */
  itemEditor(params: { itemId?: string; type?: CatalogType }): Promise<{ item: ItemEdit; categories: CategoryOption[] }>;

  /** Create or update an item, its category and its quantifiers. Returns its id. */
  saveItem(item: ItemEdit): Promise<{ id: string }>;

  /** The bundle editor's starting state: the bundle being edited (or a blank one) and what it may take. */
  bundleEditor(params: { bundleId?: string; type?: CatalogType }): Promise<{ bundle: BundleEdit; availableItems: AvailableItem[] }>;

  /** Create or update a bundle and its membership. Returns its id. */
  saveBundle(bundle: BundleEdit): Promise<{ id: string }>;

  /**
   * Create a Type by name. Throws `duplicate-name` if one already has it, ignoring case.
   *
   * Without this a catalog could only ever arrive by import: every other catalog screen starts
   * from a Type, so a user with none had nowhere to begin.
   */
  createType(name: string): Promise<void>;

  createCategory(typeName: string, name: string): Promise<void>;
  renameCategory(categoryId: string, newName: string): Promise<void>;
  setCategoryRetired(categoryId: string, retired: boolean): Promise<void>;
  deleteCategory(categoryId: string): Promise<void>;
}
