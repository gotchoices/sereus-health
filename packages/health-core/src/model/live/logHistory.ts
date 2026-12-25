/**
 * `LogHistoryModel` over the database.
 *
 * Nothing here knows about mock mode: the choice was made once, where the model was built.
 */
import { ready } from '../../sereus/host';
import { getAllLogEntries, getLogEntriesPage, getLogEntryById, type LogEntry as DbLogEntry } from '../../db/logEntries';
import { getDocumentCounts } from '../../db/documents';
import {
  HISTORY_PAGE_SIZE,
  type LogCursor,
  type LogEntry,
  type LogHistoryModel,
  type LogHistoryPage,
} from '../logHistory';

/** A database entry as History renders it: item and bundle NAMES, nothing else. */
function toEntry(e: DbLogEntry): LogEntry {
  const bundleNames = new Set<string>();
  for (const it of e.items) if (it.sourceBundleName) bundleNames.add(it.sourceBundleName);
  return {
    id: e.id,
    timestamp: e.timestamp,
    type: e.typeName,
    items: e.items.map((it) => it.name),
    bundles: bundleNames.size ? Array.from(bundleNames) : undefined,
    comment: e.comment ?? undefined,
    // Read by the database all along and dropped here, so no screen could show an entry in the zone
    // it was made in. Omitted rather than null when unknown, like the fields above.
    ...(e.eventUtcOffsetMinutes != null ? { eventUtcOffsetMinutes: e.eventUtcOffsetMinutes } : {}),
  };
}

export function createLiveLogHistory(): LogHistoryModel {
  return {
    async all(): Promise<LogEntry[]> {
      await ready();
      return (await getAllLogEntries()).map(toEntry);
    },

    async page(cursor: LogCursor | null = null, limit = HISTORY_PAGE_SIZE): Promise<LogHistoryPage> {
      await ready();
      const { entries, nextCursor } = await getLogEntriesPage(cursor, limit);
      return { entries: entries.map(toEntry), nextCursor };
    },

    async entry(entryId: string): Promise<LogEntry | null> {
      await ready();
      const e = await getLogEntryById(entryId);
      return e ? toEntry(e) : null;
    },

    async documentCounts(entryIds: readonly string[]): Promise<Map<string, number>> {
      if (!entryIds.length) return new Map();
      await ready();
      return getDocumentCounts(entryIds);
    },
  };
}
