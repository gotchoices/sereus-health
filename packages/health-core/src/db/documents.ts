/**
 * Documents attached to log entries (`design/specs/domain/documents.md`).
 *
 * This module is the SQL half only: the rows in `log_entry_documents`.  The bytes are a blob the
 * stack keeps outside the row, and putting/reading them is `src/data/entryDocuments.ts` — because a
 * put MUST happen outside any transaction (a blob put inside a transaction the transaction never
 * references loses its bytes when it ends), so the two halves cannot share one `BEGIN … COMMIT`.
 *
 * Write order is therefore: put the bytes, then insert the row naming them.  No reader ever sees a
 * reference to bytes that were never stored.
 *
 * **Every entry point checks `newSchemaState()` first.**  `log_entry_documents` arrived in schema
 * version 2, and a strand only applies a new schema when it can reach its cohort — so a phone that
 * is the sole member of an existing strand stays on version 1 for ever and the table is simply not
 * there.  Reads answer empty, writes refuse with a sentence naming the reason.  Before this, every
 * one of them threw `RelationNotFoundError` from inside Quereus, once per History page.
 */
import { DocumentsUnavailableError, getDatabase, newSchemaState } from '../sereus/host';
import { newUuid } from '../util/index';
import { withWrite } from '../sync/writeLane';

export interface EntryDocument {
  id: string;
  entryId: string;
  /** What to show the user. Not a path, and not unique within an entry. */
  name: string;
  mediaType: string | null;
  size: number;
  /** The blob reference, as stored. Null only if a put landed but the row was written without it. */
  content: string | null;
  /** ISO-8601 UTC. */
  addedAt: string;
}

export interface CreateEntryDocumentInput {
  entryId: string;
  name: string;
  mediaType: string | null;
  size: number;
  content: string;
  /** Row id to use; generated when absent. */
  id?: string;
}

function toDocument(row: Record<string, unknown>): EntryDocument {
  return {
    id: row.id as string,
    entryId: row.entryId as string,
    name: row.name as string,
    mediaType: (row.mediaType as string | null) ?? null,
    size: Number(row.size ?? 0),
    content: (row.content as string | null) ?? null,
    addedAt: row.addedAt as string,
  };
}

/** Every document on one entry, oldest first (the order they were attached). */
export async function getEntryDocuments(entryId: string): Promise<EntryDocument[]> {
  if (newSchemaState() !== 'ready') return [];
  const db = await getDatabase();
  const out: EntryDocument[] = [];
  for await (const row of db.eval(
    `SELECT id, entry_id AS entryId, name, media_type AS mediaType, size, content, added_at AS addedAt
     FROM log_entry_documents WHERE entry_id = ? ORDER BY added_at`,
    [entryId],
  )) {
    out.push(toDocument(row as Record<string, unknown>));
  }
  return out;
}

/** One document by id, or null. */
export async function getEntryDocument(documentId: string): Promise<EntryDocument | null> {
  if (newSchemaState() !== 'ready') return null;
  const db = await getDatabase();
  const row = await db.get(
    `SELECT id, entry_id AS entryId, name, media_type AS mediaType, size, content, added_at AS addedAt
     FROM log_entry_documents WHERE id = ?`,
    [documentId],
  );
  return row ? toDocument(row as Record<string, unknown>) : null;
}

/**
 * How many documents each of `entryIds` carries — for History's paperclip.  One query for the whole
 * page rather than one per row: History renders 30 entries a page and re-renders on every save.
 * Entries with none are absent from the map, not zero.
 */
export async function getDocumentCounts(entryIds: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!entryIds.length || newSchemaState() !== 'ready') return counts;
  const db = await getDatabase();
  const placeholders = entryIds.map(() => '?').join(',');
  for await (const r of db.eval(
    `SELECT entry_id AS entryId, count(*) AS n FROM log_entry_documents
     WHERE entry_id IN (${placeholders}) GROUP BY entry_id`,
    [...entryIds],
  )) {
    const row = r as Record<string, unknown>;
    counts.set(row.entryId as string, Number(row.n ?? 0));
  }
  return counts;
}

/** Insert a document row from inside the write lane. The bytes must already be put. */
export async function createEntryDocumentTx(input: CreateEntryDocumentInput): Promise<string> {
  const state = newSchemaState();
  if (state !== 'ready') throw new DocumentsUnavailableError(state);
  const db = await getDatabase();
  const id = input.id ?? newUuid();
  // One statement, no BEGIN: a single insert is atomic, and wrapping it would make this the open
  // transaction a later put is pinned under.
  await db.exec(
    'INSERT INTO log_entry_documents (id, entry_id, name, media_type, size, content, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, input.entryId, input.name, input.mediaType, input.size, input.content, new Date().toISOString()],
  );
  return id;
}

/** Insert a document row (serialized with every other write). */
export async function createEntryDocument(input: CreateEntryDocumentInput): Promise<string> {
  return withWrite(() => createEntryDocumentTx(input));
}

/** Remove one document row. The stack reclaims the bytes once no row references them. */
export async function deleteEntryDocumentTx(documentId: string): Promise<void> {
  if (newSchemaState() !== 'ready') return;
  const db = await getDatabase();
  await db.exec('DELETE FROM log_entry_documents WHERE id = ?', [documentId]);
}

/** Remove one document row (serialized with every other write). */
export async function deleteEntryDocument(documentId: string): Promise<void> {
  return withWrite(() => deleteEntryDocumentTx(documentId));
}
