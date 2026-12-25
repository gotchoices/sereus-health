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
import historyEmpty from '../../../../../mock/data/log-history.empty.json';
import historyHappy from '../../../../../mock/data/log-history.happy.json';
import statsEmpty from '../../../../../mock/data/edit-entry-stats.empty.json';
import statsHappy from '../../../../../mock/data/edit-entry-stats.happy.json';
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

/** One History fixture entry, as far as the editor needs it. */
interface HistoryEntry {
  id: string;
  timestamp: string;
  type: string;
  items?: Array<{ id: string; name: string; category?: string }>;
  quantifiers?: Array<{ itemId: string; name: string; value: number; units?: string }>;
  comment?: string | null;
}

/**
 * The entry History lists under `entryId`, as an editor draft — or null when History has no such entry.
 *
 * Without this the mock editor answered every entry with its own breakfast fixture, so History and the
 * editor described two different records (`history-editor.contract.test.ts`). The History fixture
 * carries everything a draft needs except quantifier ids, which are made up per item and name.
 */
function fromHistory(v: Variant, entryId: string | undefined, mode: EditEntryMode): EntryDraft | null {
  if (!entryId) return null;
  const list = ((v === 'empty' ? historyEmpty : historyHappy).entries ?? []) as HistoryEntry[];
  const e = list.find((x) => x.id === entryId);
  if (!e) return null;
  const items: HydratedItem[] = (e.items ?? []).map((it) => ({
    id: it.id,
    name: it.name,
    categoryName: it.category ?? null,
    isBundle: false,
    sourceBundleId: null,
    quantifiers: (e.quantifiers ?? [])
      .filter((q) => q.itemId === it.id)
      .map((q) => ({ id: `${it.id}:${q.name}`, name: q.name, minValue: null, maxValue: null, units: q.units ?? null, value: q.value })),
  }));
  return {
    id: e.id,
    mode,
    type: e.type,
    timestamp: mode === 'clone' ? new Date().toISOString() : e.timestamp,
    comment: e.comment ?? '',
    itemIds: items.map((i) => i.id),
    items,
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
      const v = check();
      if (mode === 'new') return blankDraft(mode, entryId);
      const listed = fromHistory(v, entryId, mode);
      if (listed) return listed;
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

    // Accepted and forgotten: the fixtures are a fixed picture, as for the mock's other writes.
    async submit(): Promise<void> {
      check();
    },

    async typeStats(): Promise<StatRow[]> {
      const v = check();
      const stats = (v === 'empty' ? statsEmpty : statsHappy) as { typeStats?: StatRow[] };
      return stats.typeStats ?? [];
    },
  };
}
