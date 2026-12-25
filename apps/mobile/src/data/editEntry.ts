/**
 * The entry editor, through the app model (`@serfab/health-core/model`).
 *
 * The mock/live branch that opened every function here now lives in the core as two
 * implementations of one interface, chosen once in `src/db/index.ts`.
 *
 * Four exports did NOT come along: `createLogEntry`, `updateLogEntry`, `deleteLogEntry` and
 * `getEditEntryStats` had no callers anywhere in the app — saving goes through
 * the save queue (now the core's `sync/pendingChanges`), and the stats shape was documented as "not used by the
 * current screen implementation". Moving code is what made that visible, so they were deleted
 * rather than carried across.
 */
import {
  healthModel,
  type EditEntryMode,
  type EntryDraft,
  type HydratedItem,
  type InlineItemInput,
  type ItemQuantifierDef,
  type ItemStatRow,
  type SaveItem,
  type StatRow,
  type TypeItem,
} from '@serfab/health-core/model';
import type { EntryIntent } from '@serfab/health-core';
import type { LogEntry } from '@serfab/health-core/model';

export type {
  EditEntryMode,
  HydratedItem,
  ItemQuantifierDef,
  ItemStatRow,
  SaveItem,
  StatRow,
  TypeItem,
};
/** The entry as it is being edited. Named `EditEntryModel` here for the screens that import it. */
export type EditEntryModel = EntryDraft;

export const getEditEntry = (mode: EditEntryMode, entryId?: string): Promise<EntryDraft> =>
  healthModel().entryEditor.load(mode, entryId);

export const getItemsForType = (typeId: string): Promise<TypeItem[]> =>
  healthModel().entryEditor.itemsForType(typeId);

export const getItemQuantifiers = (itemId: string): Promise<ItemQuantifierDef[]> =>
  healthModel().entryEditor.itemQuantifiers(itemId);

export const getCategoriesForTypeName = (typeName: string): Promise<Array<{ id: string; name: string }>> =>
  healthModel().entryEditor.categoriesForTypeName(typeName);

export const createInlineItem = (
  input: InlineItemInput,
): Promise<{ id: string; quantifiers: ItemQuantifierDef[] }> =>
  healthModel().entryEditor.createInlineItem(input);

export const getBundleItemIds = (bundleId: string): Promise<string[]> =>
  healthModel().entryEditor.bundleItemIds(bundleId);

export const getTypeStats = (): Promise<StatRow[]> => healthModel().entryEditor.typeStats();

/**
 * Hand a save, update or delete to the background queue; resolves once it is journaled, so the
 * editor can close. Through the model, so the mock model accepts and forgets as its other writes do.
 */
export const submitEntryChange = (intent: EntryIntent, preview?: LogEntry): Promise<void> =>
  healthModel().entryEditor.submit(intent, preview);
