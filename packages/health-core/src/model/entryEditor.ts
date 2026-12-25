/**
 * What the entry editor can read and do.
 *
 * Same seam as the other areas. The data shape an editor hands back is an `EntryDraft`: the entry
 * as it is being edited, which is not the same thing as a stored row and not the same thing as the
 * `LogEntry` History renders.
 */

import type { EntryIntent } from '../sync/pendingChanges';
import type { LogEntry } from './logHistory';

export type EditEntryMode = 'new' | 'edit' | 'clone';

export interface ItemQuantifierDef {
  id: string;
  name: string;
  minValue: number | null;
  maxValue: number | null;
  units: string | null;
}

/** An item added to the entry, with its quantifier definitions and any recorded values. */
export interface HydratedItem {
  id: string;
  name: string;
  categoryName: string | null;
  isBundle: boolean;
  sourceBundleId: string | null;
  quantifiers: Array<ItemQuantifierDef & { value?: number }>;
}

/**
 * The entry as it is being edited.
 *
 * `title` and a flat `quantifiers: QuantifierValue[]` used to sit here. Nothing ever read either:
 * the live editor set both empty on every load while the mock filled them from a fixture, and the
 * one consumer takes the entry's content from `items`. Two fields that disagreed between the
 * implementations and changed nothing either way are a trap, not a feature.
 */
export interface EntryDraft {
  id: string;
  mode: EditEntryMode;
  type: string;
  timestamp: string;
  comment: string;
  categoryId?: string;
  itemIds?: string[];
  items?: HydratedItem[];
}

export interface StatRow {
  id: string;
  name: string;
  usageCount: number;
}

export type ItemStatRow = StatRow & { isBundle: boolean };

/** An item or bundle available for a Type, across its categories — one item-picker row. */
export interface TypeItem {
  id: string;
  name: string;
  usageCount: number;
  isBundle: boolean;
  categoryId: string | null;
  categoryName: string | null;
}

/** Bundles already expanded, quantifier values attached — what a save receives. */
export interface SaveItem {
  itemId: string;
  sourceBundleId: string | null;
  quantifiers: Array<{ quantifierId: string; value: number }>;
}

export interface InlineItemInput {
  typeName: string;
  categoryName: string;
  name: string;
  quantifiers?: Array<{ name: string; minValue?: number; maxValue?: number; units?: string }>;
}

export interface EntryEditorModel {
  /** The draft to edit. `new` is an empty draft at the current time; `clone` resets the timestamp. */
  load(mode: EditEntryMode, entryId?: string): Promise<EntryDraft>;

  /** Every item and bundle available for a Type, most-used first. */
  itemsForType(typeId: string): Promise<TypeItem[]>;

  /** Quantifier definitions for one item. */
  itemQuantifiers(itemId: string): Promise<ItemQuantifierDef[]>;

  /** The categories of a Type, for the inline-creation picker. */
  categoriesForTypeName(typeName: string): Promise<Array<{ id: string; name: string }>>;

  /** Create an item — and its category and quantifiers — while logging. Idempotent by (category, name). */
  createInlineItem(input: InlineItemInput): Promise<{ id: string; quantifiers: ItemQuantifierDef[] }>;

  /** The items a bundle expands to. */
  bundleItemIds(bundleId: string): Promise<string[]>;

  /** Types with how often each has been used, most-used first. */
  typeStats(): Promise<StatRow[]>;

  /**
   * Save, update or delete an entry in the background. Resolves once the change is journaled, so the
   * editor can close; the save then runs through the write lane and is followed until the cadre holds
   * it (`sync/pendingChanges`). `preview` is how History shows the entry meanwhile.
   *
   * The mock model accepts and forgets, like its other writes. The choice used to be a build flag
   * read inside the queue; it belongs here, where every other mock/live choice is made.
   */
  submit(intent: EntryIntent, preview?: LogEntry): Promise<void>;
}
