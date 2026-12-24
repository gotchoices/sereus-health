/**
 * A whole-record backup as an archive: the canonical YAML plus the bytes of every document it
 * names (`import-export.md` · Canonical: Whole-record archive).
 *
 * The core assembles and streams it; the target writes the chunks somewhere and decides what
 * "somewhere" means. Serialising the backup to YAML is also the target's — health's app already
 * has `js-yaml`, a CLI may want JSON, and the core has no opinion worth a dependency.
 */
import { getDatabase, newSchemaState, strandBlobs } from '../sereus/host';
import { fromDbDatetime } from '../util/datetime';
import { createEntryDocumentTx } from '../db/documents';
import { readZipEntry, readZipEntryText, readZipIndex, type ReadAt, type ZipIndexEntry } from './unzip';
import { utf8, writeZip, type ZipEntry } from './zip';
import type { BackupData } from './index';

/** Where the canonical file sits inside the archive. */
export const MANIFEST_ENTRY = 'backup.yaml';

export class DocumentUnavailableForBackupError extends Error {
  constructor(readonly entry: string, readonly name: string) {
    super(`"${name}" could not be read, so it is not in this backup.`);
    this.name = 'DocumentUnavailableForBackupError';
  }
}

/** How long to wait for a member that holds a document this device does not. */
const FETCH_WAIT_MS = 30_000;

/**
 * The archive, as chunks.
 *
 * `manifest` is the serialised backup — the target's YAML, so the bytes in the archive are exactly
 * the bytes it would have written on its own. Given as text, and encoded here with the writer's
 * own UTF-8, so a caller needs no `TextEncoder`: React Native's types do not declare one.
 *
 * **A document that cannot be read stops the backup.** `import-export.md` is explicit that one is
 * "never silently omitted", and that a backup quietly missing a lab result is the worst failure
 * available here. The caller catches this and either reports it or stops, but it never gets a
 * complete-looking archive with a hole in it.
 */
export async function* writeWholeRecordArchive(
  backup: BackupData,
  manifest: string | Uint8Array,
): AsyncGenerator<Uint8Array> {
  const manifestBytes = typeof manifest === 'string' ? utf8(manifest) : manifest;
  const documents = backup.documents ?? [];
  const blobs = documents.length ? strandBlobs() : undefined;
  if (documents.length && !blobs) {
    throw new Error('The record is not open, so its documents cannot be read into a backup.');
  }

  const entries = async function* (): AsyncGenerator<ZipEntry> {
    yield { name: MANIFEST_ENTRY, size: manifestBytes.length, bytes: [manifestBytes] };
    for (const doc of documents) {
      // `entry` is `documents/<reference>`; the reference is what the blob service takes.
      const ref = doc.entry.slice(doc.entry.indexOf('/') + 1);
      yield {
        name: doc.entry,
        size: doc.size,
        bytes: (async function* () {
          try {
            yield* blobs!.read(ref as never, { waitMs: FETCH_WAIT_MS });
          } catch (cause) {
            throw new DocumentUnavailableForBackupError(doc.entry, doc.name);
          }
        })(),
      };
    }
  };

  yield* writeZip(entries());
}

/**
 * Whether this backup needs an archive at all.
 *
 * A whole-record backup of a record with no documents is a plain YAML file: there is nothing to put
 * in a container, and a readable text file is more useful than a zip around one. The user picks a
 * scope, never a format.
 */
export function needsArchive(backup: BackupData): boolean {
  return (backup.documents?.length ?? 0) > 0;
}


// ─────────────────────────────────────────────────────────────────────────────
// Reading one back
// ─────────────────────────────────────────────────────────────────────────────

/** An archive opened for reading: its manifest, and a way to reach each document's bytes. */
export interface OpenedArchive {
  /** The canonical file's text, for the target to parse with its own YAML. */
  manifest: string;
  /** Archive entry name -> its index entry. Documents only; the manifest is not in here. */
  documents: Map<string, ZipIndexEntry>;
}

export class ArchiveMissingManifestError extends Error {
  constructor() {
    super(`This archive has no ${MANIFEST_ENTRY}, so it is not a Sereus Health backup.`);
    this.name = 'ArchiveMissingManifestError';
  }
}

/**
 * Open an archive: read its index and its manifest.
 *
 * The documents are NOT read here — only located. A backup carrying hundreds of megabytes is
 * restored one document at a time, and the preview the user confirms is built from the manifest
 * alone, before any bytes move.
 */
export async function openArchive(read: ReadAt, fileSize: number): Promise<OpenedArchive> {
  const index = await readZipIndex(read, fileSize);
  const manifestEntry = index.find((e) => e.name === MANIFEST_ENTRY);
  if (!manifestEntry) throw new ArchiveMissingManifestError();
  const documents = new Map<string, ZipIndexEntry>();
  for (const entry of index) if (entry.name !== MANIFEST_ENTRY) documents.set(entry.name, entry);
  return { manifest: await readZipEntryText(read, manifestEntry), documents };
}

export interface DocumentRestoreResult {
  added: number;
  skipped: number;
  errors: string[];
}

/**
 * Put each document's bytes back and write the rows that reference them.
 *
 * Order matters and is the same as a fresh attach: the bytes go in first, then the row naming
 * them, so no reader ever sees a reference to bytes that were never stored.
 *
 * **Idempotent for free.** The archive entry is a content address, so a document already present
 * produces the same reference when put again, and a row already pointing at it is left alone. That
 * is the whole reason for naming entries by their contents rather than by display name.
 *
 * A document the archive names but does not contain is an ERROR, not a silent skip: a backup with
 * a hole in it must announce itself.
 */
export async function restoreArchiveDocuments(
  archive: OpenedArchive,
  backup: BackupData,
  read: ReadAt,
): Promise<DocumentRestoreResult> {
  const result: DocumentRestoreResult = { added: 0, skipped: 0, errors: [] };
  const metadata = new Map((backup.documents ?? []).map((d) => [d.entry, d]));
  if (!metadata.size) return result;

  // Reported once, naming the documents, rather than per document: the reason is the same for all
  // of them and it is about this device, not about the backup.
  if (newSchemaState() !== 'ready') {
    result.errors.push(
      `${metadata.size} document${metadata.size === 1 ? '' : 's'} could not be restored: this `
      + 'record is still on an older schema. The entries were imported; import the backup again '
      + 'once the record has caught up, or clear this device and import into a fresh record.',
    );
    return result;
  }

  const blobs = strandBlobs();
  if (!blobs) {
    result.errors.push('The record is not open, so documents could not be restored.');
    return result;
  }
  const db = await getDatabase();

  /**
   * Entry ids by the backup's own identity for a log: its instant and its type.
   *
   * Built once rather than queried per log, and keyed the way `import-export.md` keys an entry so
   * documents land on the rows the import just made or matched. Where two entries share an instant
   * and a type, both get the documents the backup gave that key — which is the same answer the
   * import itself gives when it cannot tell them apart.
   */
  const entryIdsByKey = new Map<string, string[]>();
  for await (const r of db.eval(
    `SELECT e.id AS id, e.timestamp AS ts, t.name AS typeName
     FROM log_entries e JOIN types t ON t.id = e.type_id`,
  )) {
    const key = `${fromDbDatetime(r.ts as string)}\u0000${r.typeName as string}`;
    const list = entryIdsByKey.get(key) ?? [];
    list.push(r.id as string);
    entryIdsByKey.set(key, list);
  }

  // Put each distinct document once, whatever number of entries name it.
  const refByArchiveEntry = new Map<string, string>();
  for (const [name, doc] of metadata) {
    const located = archive.documents.get(name);
    if (!located) {
      result.errors.push(`"${doc.name}" is named by this backup but missing from the archive.`);
      continue;
    }
    try {
      const put = await blobs.put(readZipEntry(read, located));
      refByArchiveEntry.set(name, put.ref);
    } catch (err) {
      result.errors.push(`"${doc.name}" could not be stored: ${String(err)}`);
    }
  }

  for (const log of backup.logs) {
    const entryIds = entryIdsByKey.get(`${log.timestampUtc}\u0000${log.typeName}`) ?? [];
    for (const entryId of entryIds) {
    for (const name of log.documents ?? []) {
      const ref = refByArchiveEntry.get(name);
      const doc = metadata.get(name);
      if (!ref || !doc) continue;
      const existing = await db.get(
        'SELECT id FROM log_entry_documents WHERE entry_id = ? AND content = ?',
        [entryId, ref],
      );
      if (existing) { result.skipped += 1; continue; }
      await createEntryDocumentTx({
        entryId, name: doc.name, mediaType: doc.mediaType, size: doc.size, content: ref,
      });
      result.added += 1;
    }
    }
  }
  return result;
}
