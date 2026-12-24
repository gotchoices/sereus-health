/**
 * History, through the app model (`@serfab/health-core/model`).
 *
 * This file used to BE the data layer: it loaded mock JSON, mapped database rows, and chose
 * between the two with `if (!USE_QUEREUS)` at the head of each function. All of that now lives in
 * the core as two implementations of one interface, chosen once in `src/db/index.ts`, with a
 * contract test keeping them honest.
 *
 * What is left is a thin delegation so screens keep their current imports. Screens can move to
 * `healthModel().logHistory` directly whenever they are next touched; nothing here is load-bearing.
 */
import { healthModel, type LogCursor, type LogEntry, HISTORY_PAGE_SIZE } from '@serfab/health-core/model';

export { HISTORY_PAGE_SIZE };
export type { LogCursor, LogEntry };

export const getLogHistory = (): Promise<LogEntry[]> => healthModel().logHistory.all();

export const getLogHistoryPage = (
  cursor: LogCursor | null = null,
  limit: number = HISTORY_PAGE_SIZE,
): Promise<{ entries: LogEntry[]; nextCursor: LogCursor | null }> =>
  healthModel().logHistory.page(cursor, limit);

export const getLogHistoryEntry = (entryId: string): Promise<LogEntry | null> =>
  healthModel().logHistory.entry(entryId);
