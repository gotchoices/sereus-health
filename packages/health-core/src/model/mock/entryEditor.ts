/**
 * `EntryEditorModel` from the design fixtures.
 *
 * The fixtures describe one entry being edited and a set of type statistics; they have no catalog
 * to pick from, so the pickers answer empty. That is a real limit of the fixtures rather than
 * something to fake: an empty picker is a state the screen must handle anyway, and inventing
 * plausible items here would be inventing a contract the live side never promised.
 *
 * The entry's own items are a different matter and the fixture now carries them. It used to carry
 * a `title` and a flat quantifier list instead -- fields the live editor never filled and the Edit
 * Entry screen never read -- so driving the screen into `happy` showed an entry with no items at
 * all. The contract test pins this now.
 *
 * Inline creation returns a synthetic id and no quantifiers — the screen can proceed, nothing is
 * stored, and the fixture state is unchanged.
 */
import entryHappy from '../../../../../mock/data/edit-entry.happy.json';
import statsEmpty from '../../../../../mock/data/edit-entry-stats.empty.json';
import statsHappy from '../../../../../mock/data/edit-entry-stats.happy.json';
import type {
  EditEntryMode,
  EntryDraft,
  EntryEditorModel,
  InlineItemInput,
  ItemQuantifierDef,
  StatRow,
  TypeItem,
} from '../entryEditor';
import type { Variant } from './logHistory';

class MockError extends Error {
  constructor() {
    super('mock:error');
    this.name = 'MockError';
  }
}

function blankDraft(mode: EditEntryMode, entryId?: string): EntryDraft {
  return {
    id: entryId ?? 'new',
    mode,
    type: '',
    timestamp: new Date().toISOString(),
    comment: '',
  };
}

export function createMockEntryEditor(variant: () => Variant): EntryEditorModel {
  const check = (): Variant => {
    const v = variant();
    if (v === 'error') throw new MockError();
    return v;
  };

  return {
    async load(mode: EditEntryMode, entryId?: string): Promise<EntryDraft> {
      check();
      if (mode === 'new') return blankDraft(mode, entryId);
      const base = entryHappy as unknown as EntryDraft;
      return {
        ...base,
        id: entryId ?? base.id,
        mode,
        timestamp: mode === 'clone' ? new Date().toISOString() : base.timestamp,
      };
    },

    async itemsForType(): Promise<TypeItem[]> {
      check();
      return [];
    },

    async itemQuantifiers(): Promise<ItemQuantifierDef[]> {
      check();
      return [];
    },

    async categoriesForTypeName(): Promise<Array<{ id: string; name: string }>> {
      check();
      return [];
    },

    async createInlineItem(input: InlineItemInput): Promise<{ id: string; quantifiers: ItemQuantifierDef[] }> {
      check();
      return { id: `mock-item-${input.name.toLowerCase().replace(/\W+/g, '-')}`, quantifiers: [] };
    },

    async bundleItemIds(): Promise<string[]> {
      check();
      return [];
    },

    async typeStats(): Promise<StatRow[]> {
      const v = check();
      const stats = (v === 'empty' ? statsEmpty : statsHappy) as { typeStats?: StatRow[] };
      return stats.typeStats ?? [];
    },
  };
}
