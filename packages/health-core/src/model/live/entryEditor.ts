/** `EntryEditorModel` over the database. */
import { ready } from '../../sereus/host';
import { getLogEntryById } from '../../db/logEntries';
import {
  getBundleItemIds,
  getCategoriesForType,
  getItemDetail,
  upsertItem,
} from '../../db/catalog';
import { getItemsForType, getTypeStats } from '../../db/stats';
import { submitLogChange } from '../../sync/pendingChanges';
import type {
  EditEntryMode,
  EntryDraft,
  EntryEditorModel,
  HydratedItem,
  InlineItemInput,
  ItemQuantifierDef,
  StatRow,
  TypeItem,
} from '../entryEditor';

/** The empty draft a `new` entry starts from. */
function blankDraft(mode: EditEntryMode, entryId?: string): EntryDraft {
  return {
    id: entryId ?? 'new',
    mode,
    type: '',
    timestamp: new Date().toISOString(),
    comment: '',
  };
}

export function createLiveEntryEditor(): EntryEditorModel {
  const itemQuantifiers = async (itemId: string): Promise<ItemQuantifierDef[]> => {
    await ready();
    const detail = await getItemDetail(itemId);
    return (detail?.quantifiers ?? []).map((q) => ({
      id: q.id, name: q.name, minValue: q.minValue, maxValue: q.maxValue, units: q.units,
    }));
  };

  return {
    async load(mode: EditEntryMode, entryId?: string): Promise<EntryDraft> {
      if (mode === 'new') return blankDraft(mode, entryId);
      if (!entryId) throw new Error('missing entryId');

      await ready();
      const e = await getLogEntryById(entryId);
      if (!e) throw new Error('not found');

      // Hydrate each item's FULL quantifier *definitions*, so a quantifier with no recorded value
      // still appears as an adjustable input on edit and clone — matching the fresh item-add path.
      // The entry's own quantifiers carry only the ones that had a value.
      const items: HydratedItem[] = await Promise.all(
        e.items.map(async (it) => {
          const logged = new Map((it.quantifiers ?? []).map((q) => [q.id, q.value]));
          const defs = await itemQuantifiers(it.id);
          const quantifiers = defs.length > 0
            ? defs.map((d) => ({ ...d, value: logged.get(d.id) }))
            : (it.quantifiers ?? []).map((q) => ({
                id: q.id, name: q.name,
                minValue: q.minValue ?? null, maxValue: q.maxValue ?? null, units: q.units ?? null,
                value: q.value,
              }));
          return {
            id: it.id,
            name: it.name,
            categoryName: it.categoryName ?? null,
            isBundle: false,
            sourceBundleId: it.sourceBundleId ?? null,
            quantifiers,
          };
        }),
      );

      return {
        id: e.id,
        mode,
        type: e.typeName,
        // A clone is a new occurrence of the same kind of event: everything copies but the time.
        timestamp: mode === 'clone' ? new Date().toISOString() : e.timestamp,
        comment: e.comment ?? '',
        categoryId: e.items[0]?.categoryId,
        itemIds: e.items.map((it) => it.id),
        items,
      };
    },

    async itemsForType(typeId: string): Promise<TypeItem[]> {
      await ready();
      return getItemsForType(typeId);
    },

    itemQuantifiers,

    async categoriesForTypeName(typeName: string): Promise<Array<{ id: string; name: string }>> {
      await ready();
      return getCategoriesForType(typeName);
    },

    async createInlineItem(input: InlineItemInput): Promise<{ id: string; quantifiers: ItemQuantifierDef[] }> {
      await ready();
      const id = await upsertItem({
        name: input.name,
        typeName: input.typeName,
        categoryName: input.categoryName,
        quantifiers: (input.quantifiers ?? []).map((q) => ({
          name: q.name, minValue: q.minValue, maxValue: q.maxValue, units: q.units,
        })),
      });
      return { id, quantifiers: await itemQuantifiers(id) };
    },

    async bundleItemIds(bundleId: string): Promise<string[]> {
      await ready();
      return getBundleItemIds(bundleId);
    },

    submit: (intent, preview) => submitLogChange(intent, preview),

    async typeStats(): Promise<StatRow[]> {
      await ready();
      return getTypeStats();
    },
  };
}
