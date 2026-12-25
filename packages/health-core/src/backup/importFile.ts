/**
 * What an import file is, decided from its contents, and everything in it brought in together.
 *
 * `import-export.md`: the app detects what it was given from the file's content, not its extension,
 * never asks the user which kind of file they have, and applies only what is present. Before this,
 * each screen decided for itself — GettingStarted on the phone by whether a `logs` array was there,
 * Backup & Restore by whether the name ended in `.zip`, and the web's first GettingStarted not at all,
 * so a backup dropped there imported its catalog and silently left its history behind. One answer,
 * here, for every screen and every target.
 *
 * Parsing the text is the target's (each bundles its own YAML parser); the container, the kind, and
 * what the preview and the commit cover are the core's.
 */
import { openArchive, restoreArchiveDocuments, type DocumentRestoreResult, type OpenedArchive } from './archive';
import { utf8Decode, type ReadAt } from './unzip';
import { importCanonicalCatalog, type CanonicalCatalog, type CatalogImportResult } from '../db/catalog';
import { withBulkWrite } from '../sereus/host';
import { importBackup, type BackupData, type BackupScope, type ImportPreview, type ImportProgress } from './index';

/** A file that is neither a health catalog nor a health backup. */
export class NotAHealthFileError extends Error {
  constructor(detail?: string) {
    super(`That file is not a Sereus Health catalog or backup${detail ? ` (${detail})` : ''}.`);
    this.name = 'NotAHealthFileError';
  }
}

export type ImportFile =
  /** Types, categories, items and bundles only — a starter catalog or a catalog export. */
  | { kind: 'catalog'; catalog: CanonicalCatalog }
  | {
      kind: 'backup';
      backup: BackupData;
      /** What the backup was made as; absent in older files, which carry no documents. */
      scope: BackupScope;
      /** The archive and how to read it, when the file was one. */
      archive?: { archive: OpenedArchive; read: ReadAt };
      /** Documents the backup names. */
      documents: number;
      /** A whole-record backup that arrived as its YAML alone: its entries come in, its documents cannot. */
      documentsMissing: boolean;
    };

/** A zip begins with a local file header (`PK\3\4`), or is an empty archive (`PK\5\6`). */
export function looksLikeZip(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b
    && ((head[2] === 0x03 && head[3] === 0x04) || (head[2] === 0x05 && head[3] === 0x06));
}

/**
 * Read an import file: an archive's manifest, or the file's own text, parsed by `parse` and classified.
 * `read` is random access because an archive's index is at its end; a browser `File` and a phone file
 * both give that cheaply.
 */
export async function readImportFile(read: ReadAt, size: number, parse: (text: string) => unknown): Promise<ImportFile> {
  if (size === 0) throw new NotAHealthFileError('it is empty');
  const head = await read(0, Math.min(4, size));
  if (looksLikeZip(head)) {
    const archive = await openArchive(read, size);
    const file = classifyImport(parseText(archive.manifest, parse));
    if (file.kind !== 'backup') throw new NotAHealthFileError('an archive holding a catalog rather than a backup');
    return { ...file, archive: { archive, read }, documentsMissing: false };
  }
  const text = utf8Decode(await read(0, size));
  return classifyImport(parseText(text, parse));
}

function parseText(text: string, parse: (text: string) => unknown): unknown {
  try {
    return parse(text);
  } catch (e) {
    throw new NotAHealthFileError(`it could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Which kind a parsed file is. A backup is anything carrying entries, a scope or documents — even with
 * no entries in it, its catalog is the same either way; a catalog is a `catalog` and nothing else.
 */
export function classifyImport(parsed: unknown): ImportFile {
  if (!parsed || typeof parsed !== 'object') throw new NotAHealthFileError();
  const p = parsed as Partial<BackupData> & { catalog?: unknown };
  const isBackup = Array.isArray(p.logs) || p.scope !== undefined || Array.isArray(p.documents);
  if (isBackup) {
    const backup = { ...(p as BackupData), logs: p.logs ?? [], catalog: p.catalog ?? emptyCatalog() } as BackupData;
    const scope: BackupScope = p.scope ?? 'log-history';
    const documents = backup.documents?.length ?? 0;
    return { kind: 'backup', backup, scope, documents, documentsMissing: scope === 'whole-record' && documents > 0 };
  }
  if (p.catalog && typeof p.catalog === 'object') return { kind: 'catalog', catalog: parsed as CanonicalCatalog };
  throw new NotAHealthFileError('it has no "catalog"');
}

function emptyCatalog(): BackupData['catalog'] {
  return { types: [], categories: [], items: [], bundles: [] };
}

/** What importing a file would do (or did): one shape for both kinds, for a preview that names everything. */
export interface ImportSummary {
  kind: ImportFile['kind'];
  /** Present for a catalog file, whose import counts these. */
  typesAdd?: number;
  categoriesAdd?: number;
  itemsAdd: number;
  itemsSkip: number;
  bundlesAdd: number;
  entriesAdd: number;
  entriesSkip: number;
  /** Documents the file carries (a preview) or that were restored (a commit). */
  documents: number;
  documentsSkipped?: number;
  warnings: string[];
  errors: string[];
}

function fromCatalog(r: CatalogImportResult): ImportSummary {
  return {
    kind: 'catalog', typesAdd: r.typesAdd, categoriesAdd: r.categoriesAdd, itemsAdd: r.itemsAdd, itemsSkip: r.itemsSkip,
    bundlesAdd: r.bundlesAdd, entriesAdd: 0, entriesSkip: 0, documents: 0, warnings: r.warnings, errors: [],
  };
}

function fromBackup(r: ImportPreview, file: Extract<ImportFile, { kind: 'backup' }>): ImportSummary {
  const warnings = [...r.warnings];
  if (file.documentsMissing) {
    warnings.unshift(
      `This backup names ${file.documents} document${file.documents === 1 ? '' : 's'}, but arrived without them `
        + '(its archive was not used). The entries are restored; their documents are not.',
    );
  }
  return {
    kind: 'backup', itemsAdd: r.catalogItemsAdd, itemsSkip: r.catalogItemsSkip, bundlesAdd: r.bundlesAdd,
    entriesAdd: r.logsAdd, entriesSkip: r.logsSkip, documents: file.archive ? file.documents : 0,
    warnings, errors: r.errors,
  };
}

/** A dry run of everything in the file. Writes nothing. */
export async function previewImportFile(file: ImportFile): Promise<ImportSummary> {
  if (file.kind === 'catalog') return fromCatalog(await importCanonicalCatalog(file.catalog, { dryRun: true }));
  return fromBackup(await importBackup(file.backup, { mode: 'merge', dryRun: true }), file);
}

/**
 * Bring in everything the file holds: a catalog; or a backup's catalog, entries and — from an archive —
 * documents, last, because their rows reference the entries just made or matched. `replace` clears the
 * record first (Backup & Restore offers it; a first run has nothing to replace).
 */
export async function commitImportFile(
  file: ImportFile,
  options: { mode?: 'merge' | 'replace'; onProgress?: (p: ImportProgress) => void } = {},
): Promise<ImportSummary> {
  if (file.kind === 'catalog') {
    return fromCatalog(await withBulkWrite(() => importCanonicalCatalog(file.catalog, { dryRun: false })));
  }
  const result = fromBackup(
    await importBackup(file.backup, { mode: options.mode ?? 'merge', onProgress: options.onProgress }),
    file,
  );
  if (file.archive) {
    const restored: DocumentRestoreResult = await restoreArchiveDocuments(file.archive.archive, file.backup, file.archive.read);
    result.documents = restored.added;
    result.documentsSkipped = restored.skipped;
    result.errors.push(...restored.errors);
  }
  return result;
}
