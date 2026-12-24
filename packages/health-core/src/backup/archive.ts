/**
 * A whole-record backup as an archive: the canonical YAML plus the bytes of every document it
 * names (`import-export.md` · Canonical: Whole-record archive).
 *
 * The core assembles and streams it; the target writes the chunks somewhere and decides what
 * "somewhere" means. Serialising the backup to YAML is also the target's — health's app already
 * has `js-yaml`, a CLI may want JSON, and the core has no opinion worth a dependency.
 */
import { strandBlobs } from '../sereus/host';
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
