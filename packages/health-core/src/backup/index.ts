/**
 * Backup and restore: the data-portability contract (`design/specs/domain/import-export.md`).
 *
 * A core DOMAIN module, not a model area, and deliberately so: it is not "what a screen reads",
 * and there is no fixture-backed backup anyone would want. What it needs is round-trip tests
 * against a real database -- which is exactly what the core can now do and the app never could.
 */
import { getDatabase, newSchemaState, ready, withBulkWrite } from '../sereus/host';
import { createLogger } from '../util/logger';
import { fromDbDatetime } from '../util/datetime';
import {
  getAllCatalogBundles,
  importCanonicalCatalog,
  type CanonicalCatalog,
} from '../db/catalog';
import { getAllLogEntries, createLogEntriesBulk, type CreateLogEntryInput } from '../db/logEntries';
import { clearAllData } from '../db/clear';
export { planDocumentCollection, type DocumentCollectionPlan } from './plan';
export {
  writeWholeRecordArchive,
  needsArchive,
  MANIFEST_ENTRY,
  DocumentUnavailableForBackupError,
  openArchive,
  restoreArchiveDocuments,
  ArchiveMissingManifestError,
  type OpenedArchive,
  type DocumentRestoreResult,
} from './archive';
export { NotAnArchiveError, CompressedArchiveError, type ReadAt } from './unzip';
export { ArchiveTooLargeError, MAX_ARCHIVE_BYTES } from './zip';
export {
  readImportFile,
  classifyImport,
  looksLikeZip,
  previewImportFile,
  commitImportFile,
  NotAHealthFileError,
  type ImportFile,
  type ImportSummary,
} from './importFile';

const logger = createLogger('backup');

/**
 * What a backup covers (`import-export.md` · What users can export).
 *
 * The user picks a SCOPE, never a format: the container follows from what is in it.
 */
export type BackupScope = 'whole-record' | 'log-history';

/**
 * One attached document, as a backup names it.
 *
 * `entry` is where the bytes live in the archive, and it is a **fingerprint of the contents** —
 * the document's own blob reference, which is already a content address. Three things follow, and
 * all three are the point: two documents may share a display name without colliding; the same
 * document attached to two entries is stored once; and import idempotency needs no rule of its own,
 * because re-importing finds the same bytes under the same name.
 *
 * The display name lives here, beside the reference — never in the archive path.
 */
export interface BackupDocument {
  /** The archive entry holding the bytes, e.g. `documents/bafkrei…`. */
  entry: string;
  /** What to show the user. Not a path, and not unique. */
  name: string;
  mediaType: string | null;
  size: number;
}

export interface BackupData {
  version: number;
  exportedAtUtc: string;
  /**
   * What the user asked for. Absent on a backup written before scopes existed, which is read as
   * `log-history`: such a file has no documents in it, whatever it was called.
   */
  scope?: BackupScope;
  catalog: {
    types: Array<{ name: string }>;
    categories: Array<{ typeName: string; name: string }>;
    items: Array<{
      typeName: string;
      categoryName: string;
      name: string;
      description?: string;
      quantifiers?: Array<{
        name: string;
        minValue?: number;
        maxValue?: number;
        units?: string;
      }>;
    }>;
    bundles: Array<{
      typeName: string;
      name: string;
      itemNames: string[];
    }>;
  };
  logs: Array<{
    timestampUtc: string;
    /** Originating-zone offset (minutes; local = UTC + offset) — preserved so a
     *  restored entry still displays in the zone it was logged in. */
    eventUtcOffsetMinutes?: number | null;
    typeName: string;
    items: Array<{
      categoryName: string;
      itemName: string;
      quantifiers?: Array<{
        name: string;
        value: number;
        units?: string;
      }>;
    }>;
    comment?: string;
    /** Archive entries of this entry's documents. Present only in a `whole-record` backup. */
    documents?: string[];
  }>;
  /**
   * Metadata for every document the backup names — the bytes themselves are in the archive.
   * Present only in a `whole-record` backup, and empty when the record has none.
   */
  documents?: BackupDocument[];
  settings: Record<string, any>;
}

/**
 * Export all app data for backup (YAML format per design/specs/domain/import-export.md).
 * Aims to be lossless for a device move: taxonomy (incl. empty categories),
 * item quantifier definitions, bundles, and log entries with their originating
 * zone offset. (Retired state and settings are not yet captured — see the
 * generated spec.)
 */
export async function exportBackup(options: { scope?: BackupScope } = {}): Promise<BackupData> {
  const scope: BackupScope = options.scope ?? 'log-history';
  await ready();
  const db = await getDatabase();

  // Authoritative types + categories straight from the tables, so **empty**
  // categories (and item-less types) survive the round-trip.
  const types: Array<{ name: string }> = [];
  for await (const r of db.eval('SELECT name FROM types ORDER BY display_order, name')) {
    types.push({ name: r.name as string });
  }
  const categories: Array<{ typeName: string; name: string }> = [];
  for await (const r of db.eval(
    'SELECT c.name AS categoryName, t.name AS typeName FROM categories c JOIN types t ON t.id = c.type_id ORDER BY t.name, c.name',
  )) {
    categories.push({ typeName: r.typeName as string, name: r.categoryName as string });
  }

  // Items + quantifier definitions, batched (2 flat queries + JS assembly) rather
  // than getItemDetail per item (which was the same N+1 that made export slow).
  type ItemDef = {
    id: string;
    typeName: string;
    categoryName: string;
    name: string;
    description?: string;
    quantifiers: Array<{ name: string; minValue?: number; maxValue?: number; units?: string }>;
  };
  const itemDefs = new Map<string, ItemDef>();
  for await (const r of db.eval(`
    SELECT i.id AS id, i.name AS name, i.description AS description, t.name AS typeName, c.name AS categoryName
    FROM items i JOIN categories c ON c.id = i.category_id JOIN types t ON t.id = c.type_id
    ORDER BY t.display_order, c.name, i.name
  `)) {
    itemDefs.set(r.id as string, {
      id: r.id as string,
      typeName: r.typeName as string,
      categoryName: r.categoryName as string,
      name: r.name as string,
      description: (r.description as string) ?? undefined,
      quantifiers: [],
    });
  }
  for await (const r of db.eval(`
    SELECT item_id AS itemId, name AS name, min_value AS minValue, max_value AS maxValue, units AS units
    FROM item_quantifiers ORDER BY name ASC
  `)) {
    const def = itemDefs.get(r.itemId as string);
    if (def) def.quantifiers.push({
      name: r.name as string,
      minValue: (r.minValue as number) ?? undefined,
      maxValue: (r.maxValue as number) ?? undefined,
      units: (r.units as string) ?? undefined,
    });
  }

  const items = Array.from(itemDefs.values()).map((d) => ({
    typeName: d.typeName,
    categoryName: d.categoryName,
    name: d.name,
    description: d.description,
    quantifiers: d.quantifiers.length > 0 ? d.quantifiers : undefined,
  }));

  // Bundles as member item names.
  const bundlesList = await getAllCatalogBundles();
  const itemIdToName = new Map(Array.from(itemDefs.values()).map((d) => [d.id, d.name]));
  const bundles = bundlesList.map((bundle) => ({
    typeName: bundle.type,
    name: bundle.name,
    itemNames: bundle.itemIds.map((id) => itemIdToName.get(id) ?? id),
  }));

  // Log entries (values + originating-zone offset).
  const logsList = await getAllLogEntries();
  const logs = logsList.map((entry) => ({
    timestampUtc: entry.timestamp,
    eventUtcOffsetMinutes: entry.eventUtcOffsetMinutes ?? undefined,
    typeName: entry.typeName,
    items: entry.items.map((item) => ({
      categoryName: item.categoryName,
      itemName: item.name,
      quantifiers:
        item.quantifiers && item.quantifiers.length > 0
          ? item.quantifiers.map((q) => ({ name: q.name, value: q.value, units: q.units ?? undefined }))
          : undefined,
    })),
    comment: entry.comment ?? undefined,
  }));

  // Documents only in a whole-record backup, by definition: a log-history backup is the one that
  // "never has to collect anything first" (`import-export.md`).
  const documents = scope === 'whole-record' ? await collectDocumentMetadata(logs) : undefined;

  return {
    version: 1,
    exportedAtUtc: new Date().toISOString(),
    scope,
    catalog: { types, categories, items, bundles },
    logs,
    ...(documents ? { documents } : {}),
    settings: {}, // theme/reminders not yet persisted; API keys deliberately excluded (secure storage).
  };
}

/**
 * Name every document the exported logs carry, and attach those names to the logs.
 *
 * Mutates `logs` to add each entry's `documents` list — deliberately, because the two must agree
 * and building them apart is how they stop agreeing.
 *
 * The archive entry is the document's own blob reference, which is already a content address, so a
 * document attached to two entries is named once and appears once in `documents`.
 */
async function collectDocumentMetadata(
  logs: BackupData['logs'],
): Promise<BackupDocument[]> {
  // A strand still on schema 1 holds no documents, so a whole-record backup of it is exactly its
  // log history — and `needsArchive` will say so, giving plain YAML rather than an empty archive.
  if (newSchemaState() !== 'ready') return [];
  const db = await getDatabase();
  const byEntryId = new Map<string, string[]>();
  const documents = new Map<string, BackupDocument>();

  for await (const r of db.eval(
    `SELECT d.entry_id AS entryId, d.name AS name, d.media_type AS mediaType, d.size AS size,
            d.content AS content, e.timestamp AS ts, t.name AS typeName
     FROM log_entry_documents d
     JOIN log_entries e ON e.id = d.entry_id
     JOIN types t ON t.id = e.type_id
     WHERE d.content IS NOT NULL
     ORDER BY d.added_at`,
  )) {
    const entry = `documents/${r.content as string}`;
    if (!documents.has(entry)) {
      documents.set(entry, {
        entry,
        name: r.name as string,
        mediaType: (r.mediaType as string | null) ?? null,
        size: Number(r.size ?? 0),
      });
    }
    const key = `${fromDbDatetime(r.ts as string)}\u0000${r.typeName as string}`;
    const list = byEntryId.get(key) ?? [];
    if (!list.includes(entry)) list.push(entry);
    byEntryId.set(key, list);
  }

  for (const log of logs) {
    const key = `${log.timestampUtc}\u0000${log.typeName}`;
    const entries = byEntryId.get(key);
    if (entries?.length) log.documents = entries;
  }
  return Array.from(documents.values());
}

export interface ImportPreview {
  catalogItemsAdd: number;
  catalogItemsUpdate: number;
  catalogItemsSkip: number;
  bundlesAdd: number;
  bundlesUpdate: number;
  bundlesSkip: number;
  logsAdd: number;
  logsUpdate: number;
  logsSkip: number;
  errors: string[];
  warnings: string[];
}

export interface ImportProgress {
  /** Which phase is running. `catalog` reports no count (one atomic insert). */
  phase: 'catalog' | 'entries';
  done: number;
  total: number;
}

export interface ImportOptions {
  mode: 'merge' | 'replace';
  dryRun?: boolean;
  /** Progress callback for the (potentially long) write phases. */
  onProgress?: (p: ImportProgress) => void;
}

function emptyPreview(): ImportPreview {
  return {
    catalogItemsAdd: 0, catalogItemsUpdate: 0, catalogItemsSkip: 0,
    bundlesAdd: 0, bundlesUpdate: 0, bundlesSkip: 0,
    logsAdd: 0, logsUpdate: 0, logsSkip: 0,
    errors: [], warnings: [],
  };
}

/** Idempotency key for a log entry: (timestampUtc, typeName, sorted item names). */
function logKey(timestampUtc: string, typeName: string, itemNames: string[]): string {
  return `${timestampUtc}|${typeName.toLowerCase()}|${itemNames.map((n) => n.toLowerCase()).sort().join(',')}`;
}

/**
 * Import backup data (YAML/JSON canonical form, per import-export.md).
 *
 * - `mode: 'replace'` (non-dry-run) clears all local data first, then imports.
 * - Catalog (types/categories/items[quantifiers]/bundles) reuses the tested
 *   `importCanonicalCatalog` (idempotent by name identity).
 * - Logs are imported here: idempotent by `(timestampUtc, typeName, set(items))`,
 *   resolving item/quantifier ids by name and preserving `eventUtcOffsetMinutes`.
 * - `dryRun: true` computes preview counts without writing.
 */
export async function importBackup(
  backupData: BackupData,
  options: ImportOptions = { mode: 'merge' },
): Promise<ImportPreview> {
  // A restore is a bulk write: run it with the strand online (see withBulkWrite). A preview writes nothing.
  return options.dryRun ? importBackupImpl(backupData, options) : withBulkWrite(() => importBackupImpl(backupData, options));
}

async function importBackupImpl(
  backupData: BackupData,
  options: ImportOptions,
): Promise<ImportPreview> {
  const preview = emptyPreview();

  // Validate structure.
  if (!backupData || !backupData.version || !backupData.exportedAtUtc) {
    preview.errors.push('Invalid backup file: missing version or exportedAtUtc');
    return preview;
  }

  const _phase: Record<string, number> = {}; // dev: per-phase timings (logged at end)
  let _t0 = Date.now();

  await ready();
  const db = await getDatabase();
  _phase.init = Date.now() - _t0;

  const write = !options.dryRun;

  // Replace mode: clear everything first (real runs only).
  if (options.mode === 'replace' && write) {
    _t0 = Date.now();
    await clearAllData();
    _phase.clear = Date.now() - _t0;
  }

  // ── Catalog (reuse the canonical importer) ─────────────────────────────────
  const canonical: CanonicalCatalog = {
    version: backupData.version,
    catalog: {
      types: backupData.catalog?.types ?? [],
      categories: backupData.catalog?.categories ?? [],
      items: (backupData.catalog?.items ?? []).map((it) => ({
        typeName: it.typeName,
        categoryName: it.categoryName,
        name: it.name,
        description: it.description,
        quantifiers: it.quantifiers,
      })),
      bundles: (backupData.catalog?.bundles ?? []).map((b) => ({
        typeName: b.typeName,
        name: b.name,
        members: (b.itemNames ?? []).map((n) => ({ itemName: n })),
      })),
    },
  };
  // Announce the catalog phase and yield once so the UI paints its indicator
  // *before* the (single, atomic) catalog transaction blocks the JS thread. We
  // deliberately do NOT report per-item counts here — that would require yielding
  // inside the open transaction.
  if (write) {
    options.onProgress?.({ phase: 'catalog', done: 0, total: 0 });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  _t0 = Date.now();
  const cat = await importCanonicalCatalog(canonical, { dryRun: options.dryRun ?? false });
  _phase.catalog = Date.now() - _t0;
  preview.catalogItemsAdd = cat.itemsAdd;
  preview.catalogItemsSkip = cat.itemsSkip;
  preview.bundlesAdd = cat.bundlesAdd;
  preview.bundlesSkip = cat.bundlesSkip;
  preview.warnings.push(...cat.warnings);

  // ── Logs ───────────────────────────────────────────────────────────────────
  if (backupData.logs && backupData.logs.length > 0) {
    // Existing keys — after a replace clear this is empty. In merge/dry-run it
    // reflects current data so re-import doesn't duplicate.
    _t0 = Date.now();
    const existing = await getAllLogEntries();
    _phase.getExisting = Date.now() - _t0;
    const seen = new Set(existing.map((e) => logKey(e.timestamp, e.typeName, e.items.map((i) => i.name))));

    // Preload name→id resolution maps ONCE (three queries) instead of the
    // per-entry N+1 lookups that made large restores crawl.
    const SEP = '\u0000';
    const typeIdByName = new Map<string, string>();
    const itemIdByKey = new Map<string, string>(); // `${typeId}${SEP}${categoryName}${SEP}${itemName}`
    const qidByKey = new Map<string, string>(); // `${itemId}${SEP}${quantifierName}`
    _t0 = Date.now();
    {
      const s = await db.prepare('SELECT id, name FROM types');
      for await (const r of s.all()) typeIdByName.set(r.name as string, r.id as string);
      await s.finalize();
    }
    {
      const s = await db.prepare(
        'SELECT i.id AS id, i.name AS itemName, c.name AS categoryName, c.type_id AS typeId FROM items i JOIN categories c ON c.id = i.category_id',
      );
      for await (const r of s.all()) {
        itemIdByKey.set(`${r.typeId as string}${SEP}${r.categoryName as string}${SEP}${r.itemName as string}`, r.id as string);
      }
      await s.finalize();
    }
    {
      const s = await db.prepare('SELECT id, item_id AS itemId, name FROM item_quantifiers');
      for await (const r of s.all()) qidByKey.set(`${r.itemId as string}${SEP}${r.name as string}`, r.id as string);
      await s.finalize();
    }
    // A dry run has not written the catalog, so resolve against the catalog as the import WOULD
    // leave it: the record's own rows plus the backup's, under stand-in ids. Without this, a preview
    // on an empty record (every first restore) reported each entry as skipped for an unknown type.
    if (!write) {
      for (const t of backupData.catalog?.types ?? []) {
        if (!typeIdByName.has(t.name)) typeIdByName.set(t.name, `preview:type:${t.name}`);
      }
      for (const it of backupData.catalog?.items ?? []) {
        const typeId = typeIdByName.get(it.typeName);
        if (!typeId) continue;
        const key = `${typeId}${SEP}${it.categoryName}${SEP}${it.name}`;
        if (!itemIdByKey.has(key)) itemIdByKey.set(key, `preview:item:${key}`);
        const itemId = itemIdByKey.get(key)!;
        for (const q of it.quantifiers ?? []) {
          const qk = `${itemId}${SEP}${q.name}`;
          if (!qidByKey.has(qk)) qidByKey.set(qk, `preview:q:${qk}`);
        }
      }
    }
    _phase.preload = Date.now() - _t0;

    // Resolve every backup log into insert-ready input, in memory (no writes),
    // preserving the original skip/warning semantics.
    _t0 = Date.now();
    const toInsert: CreateLogEntryInput[] = [];
    for (const log of backupData.logs) {
      const key = logKey(log.timestampUtc, log.typeName, log.items.map((i) => i.itemName));
      if (seen.has(key)) {
        preview.logsSkip++; // idempotent: entry already present (value/comment updates are a future refinement)
        continue;
      }
      const typeId = typeIdByName.get(log.typeName);
      if (!typeId) {
        preview.warnings.push(`Log ${log.timestampUtc}: unknown type "${log.typeName}" — skipped`);
        preview.logsSkip++;
        continue;
      }
      const items: CreateLogEntryInput['items'] = [];
      for (const it of log.items) {
        const itemId = itemIdByKey.get(`${typeId}${SEP}${it.categoryName}${SEP}${it.itemName}`);
        if (!itemId) {
          preview.warnings.push(`Log ${log.timestampUtc}: item "${it.itemName}" not found — skipped`);
          continue;
        }
        const quantifiers: Array<{ quantifierId: string; value: number }> = [];
        for (const q of it.quantifiers ?? []) {
          const qid = qidByKey.get(`${itemId}${SEP}${q.name}`);
          if (qid) quantifiers.push({ quantifierId: qid, value: q.value });
          else preview.warnings.push(`Log ${log.timestampUtc}: quantifier "${q.name}" on "${it.itemName}" not found — value dropped`);
        }
        items.push({ itemId, sourceBundleId: null, quantifiers });
      }
      // An entry may have no items — a comment or a document (domain/logging.md) — and restores as
      // such. Only an entry whose items ALL failed to resolve is refused: restoring it bare would
      // lose what it recorded without saying so.
      if (items.length === 0 && log.items.length > 0) {
        preview.errors.push(`Log ${log.timestampUtc}: no resolvable items — skipped`);
        preview.logsSkip++;
        continue;
      }
      seen.add(key);
      if (!write) {
        preview.logsAdd++;
        continue;
      }
      toInsert.push({
        timestamp: log.timestampUtc,
        typeId,
        comment: log.comment ?? null,
        eventUtcOffsetMinutes: log.eventUtcOffsetMinutes ?? null,
        items,
      });
    }
    _phase.resolve = Date.now() - _t0;

    // Insert in batched transactions (a few commits, not one-per-entry),
    // reporting progress for the UI.
    if (write && toInsert.length > 0) {
      _t0 = Date.now();
      const result = await createLogEntriesBulk(toInsert, {
        onProgress: (done, total) => options.onProgress?.({ phase: 'entries', done, total }),
      });
      _phase.insert = Date.now() - _t0;
      preview.logsAdd += result.added;
      preview.errors.push(...result.errors);
    }
  }

  if (write) {
    // Per-phase timings. Was gated on React Native's `__DEV__`, which does not exist outside it;
    // a debug-level log is the portable equivalent and is filtered by the logger, not the build.
    logger.debug(
      `[ImportPhases] mode=${options.mode} total=${Object.values(_phase).reduce((a, b) => a + b, 0)}ms  ` +
        Object.entries(_phase).map(([k, v]) => `${k}=${v}ms`).join('  '),
    );
  }

  return preview;
}
