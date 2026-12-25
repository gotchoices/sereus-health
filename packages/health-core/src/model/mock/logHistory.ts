/**
 * `LogHistoryModel` from the design fixtures.
 *
 * These are the deterministic states the screen specs and the scenario screenshots are written
 * against (`design/generated/mobile/scenarios/`). They answer from JSON and touch no database, so
 * a screen can be driven into `happy`, `empty` or `error` with nothing else running.
 *
 * The fixtures are read from the project's shared `mock/data/`, not copied here: the scenario
 * system renders from the same files, and two copies would drift in exactly the way this whole
 * restructure exists to prevent.
 *
 * `contract.test.ts` runs the same tests against this and the live model. A check that fails here
 * means the fixtures describe something the real queries could never produce — which is how the
 * two are kept honest.
 */
import empty from '../../../../../mock/data/log-history.empty.json';
import happy from '../../../../../mock/data/log-history.happy.json';
import {
  type LogCursor,
  type LogEntry,
  type LogHistoryModel,
  type LogHistoryPage,
} from '../logHistory';

/** Which deterministic state the fixtures answer from. */
export type Variant = 'happy' | 'empty' | 'error';

interface FixtureEntry {
  id: string;
  timestamp: string;
  type: string;
  items?: Array<{ id: string; name: string; category: string }>;
  bundles?: Array<{ id: string; name: string }>;
  comment?: string | null;
  eventUtcOffsetMinutes?: number | null;
}

function toEntry(e: FixtureEntry): LogEntry {
  return {
    id: e.id,
    timestamp: e.timestamp,
    type: e.type,
    items: (e.items ?? []).map((it) => it.name),
    bundles: (e.bundles ?? []).length ? e.bundles!.map((b) => b.name) : undefined,
    comment: e.comment ?? undefined,
    ...(e.eventUtcOffsetMinutes != null ? { eventUtcOffsetMinutes: e.eventUtcOffsetMinutes } : {}),
  };
}

/** The `error` variant throws where a real failure would, so error states can be driven. */
class MockError extends Error {
  constructor() {
    super('mock:error');
    this.name = 'MockError';
  }
}

export function createMockLogHistory(variant: () => Variant): LogHistoryModel {
  const entries = (): LogEntry[] => {
    const v = variant();
    if (v === 'error') throw new MockError();
    return ((v === 'empty' ? empty : happy).entries as FixtureEntry[]).map(toEntry);
  };

  return {
    async all(): Promise<LogEntry[]> {
      return entries();
    },

    async page(cursor: LogCursor | null = null): Promise<LogHistoryPage> {
      // The fixtures do not paginate: the first page is everything, and then it is done. Stated
      // here rather than faked, so a test that cares about paging uses the live model.
      if (cursor) return { entries: [], nextCursor: null };
      return { entries: entries(), nextCursor: null };
    },

    async entry(entryId: string): Promise<LogEntry | null> {
      return entries().find((e) => e.id === entryId) ?? null;
    },

    async documentCounts(entryIds: readonly string[]): Promise<Map<string, number>> {
      // No fixture carries documents yet, so every entry has none — absent, not zero.
      void entryIds;
      return new Map();
    },
  };
}
