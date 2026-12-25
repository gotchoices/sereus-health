/**
 * What the History screen can read.
 *
 * This is the seam the screen stands on: it sees one `LogHistoryModel` and nothing behind it —
 * not whether the answers come from fixtures or from the database. **Choosing an implementation is
 * configuration, made once, outside every screen** (`src/model/index.ts`), rather than a branch
 * inside every function.
 *
 * Health used to do the latter: `if (!USE_QUEREUS) { …mock… }` at the head of each exported
 * function, 51 of them across the data layer. The cost was not the branches but that nothing could
 * check the two halves still agreed — the fixtures were free to describe a shape the real queries
 * could never produce. `contract.test.ts` runs the same tests against both implementations, which
 * is how they stay honest. The pattern is taleus's (`packages/taleus-model`).
 */

/** How many entries History loads per page. */
export const HISTORY_PAGE_SIZE = 30;

/** An opaque position in the history, from a previous page. */
export interface LogCursor {
  ts: string;
  id: string;
}

/** One entry as History renders it. */
export interface LogEntry {
  id: string;
  timestamp: string;
  type: 'Activity' | 'Condition' | 'Outcome' | string;
  items: string[];
  bundles?: string[];
  comment?: string;
  /**
   * The UTC offset in effect where the entry was logged, in minutes (local = UTC + offset; Paris in
   * summer is +120). History shows an entry in the zone it was made in, not the viewer's
   * (`design/specs/mobile/global/general.md` → Time and timestamps). Omitted when unknown — entries
   * from before offsets were recorded — and a reader then falls back to the viewer's zone.
   */
  eventUtcOffsetMinutes?: number;
}

export interface LogHistoryPage {
  entries: LogEntry[];
  nextCursor: LogCursor | null;
}

export interface LogHistoryModel {
  /** Every entry, newest first. */
  all(): Promise<LogEntry[]>;

  /**
   * One page, newest first, for infinite scroll. `cursor` is the previous page's `nextCursor`
   * (null for the first page); the returned `nextCursor` is null when there are no more.
   */
  page(cursor?: LogCursor | null, limit?: number): Promise<LogHistoryPage>;

  /**
   * One entry as History renders it, or null if it does not exist — deleted, or never written.
   * Lets a single row be patched in after a background save lands instead of reloading the list.
   */
  entry(entryId: string): Promise<LogEntry | null>;

  /** How many documents each of `entryIds` carries. Entries with none are absent, not zero. */
  documentCounts(entryIds: readonly string[]): Promise<Map<string, number>>;
}
