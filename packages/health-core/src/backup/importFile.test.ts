/**
 * An import file is what its contents say, and importing it brings in all of it.
 *
 * The defect this pins: a backup given to GettingStarted on the web imported its catalog and dropped
 * its entries, because that screen treated every file as a catalog.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { getAllLogEntries } from '../db/logEntries';
import { writeZip, utf8 } from './zip';
import { classifyImport, commitImportFile, looksLikeZip, NotAHealthFileError, previewImportFile, readImportFile } from './importFile';
import { MANIFEST_ENTRY } from './archive';
import type { ReadAt } from './unzip';

const catalog = {
  types: [{ name: 'Activity' }],
  categories: [{ typeName: 'Activity', name: 'Eating' }],
  items: [{ typeName: 'Activity', categoryName: 'Eating', name: 'Rice' }],
  bundles: [],
};
const backup = {
  version: 1,
  exportedAtUtc: '2026-12-01T00:00:00.000Z',
  scope: 'log-history',
  catalog,
  logs: [{ timestampUtc: '2026-11-30T12:00:00.000Z', typeName: 'Activity', items: [{ categoryName: 'Eating', itemName: 'Rice' }], comment: 'lunch' }],
  settings: {},
};

const bytesReader = (b: Uint8Array): ReadAt => async (offset, length) => b.slice(offset, offset + length);
const textFile = (text: string) => { const b = utf8(text); return [bytesReader(b), b.length] as const; };

let db: Database;
beforeEach(async () => { db = await openMemoryDatabase(); void db; });

describe('what a file is', () => {
  it('is a catalog when it holds a catalog and nothing else', () => {
    expect(classifyImport({ version: 1, catalog }).kind).toBe('catalog');
  });

  it('is a backup when it carries entries, whatever its name', () => {
    const f = classifyImport(backup);
    expect(f.kind).toBe('backup');
  });

  it('is a backup with no entries too, when it says it is one', () => {
    expect(classifyImport({ ...backup, logs: [] }).kind).toBe('backup');
    expect(classifyImport({ scope: 'log-history', catalog }).kind).toBe('backup');
  });

  it('flags a whole-record backup that arrived without its archive', () => {
    const f = classifyImport({ ...backup, scope: 'whole-record', documents: [{ entry: 'documents/x', name: 'a.pdf', mediaType: null, size: 1 }] });
    expect(f.kind === 'backup' && f.documentsMissing).toBe(true);
  });

  it('refuses anything else, saying so', () => {
    expect(() => classifyImport({ hello: 'world' })).toThrow(NotAHealthFileError);
    expect(() => classifyImport('text')).toThrow(NotAHealthFileError);
  });

  it('knows a zip by its first bytes', () => {
    expect(looksLikeZip(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(looksLikeZip(utf8('version: 1'))).toBe(false);
  });
});

describe('reading a file', () => {
  it('reads JSON text through the parser it is given', async () => {
    const f = await readImportFile(...textFile(JSON.stringify(backup)), JSON.parse);
    expect(f.kind).toBe('backup');
  });

  it('reads a backup out of an archive, whatever the file is called', async () => {
    const parts: Uint8Array[] = [];
    const manifest = utf8(JSON.stringify(backup));
    for await (const c of writeZip([{ name: MANIFEST_ENTRY, size: manifest.length, bytes: [manifest] }])) parts.push(c);
    const zip = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { zip.set(p, o); o += p.length; }
    const f = await readImportFile(bytesReader(zip), zip.length, JSON.parse);
    expect(f.kind === 'backup' && !!f.archive).toBe(true);
  });

  it('refuses an empty file and unreadable text', async () => {
    await expect(readImportFile(...textFile(''), JSON.parse)).rejects.toThrow(NotAHealthFileError);
    await expect(readImportFile(...textFile('{not json'), JSON.parse)).rejects.toThrow(NotAHealthFileError);
  });
});

describe('importing it', () => {
  it('previews a backup with its entries, and writes nothing', async () => {
    const s = await previewImportFile(classifyImport(backup));
    expect(s).toMatchObject({ kind: 'backup', itemsAdd: 1, entriesAdd: 1 });
    expect(await getAllLogEntries()).toHaveLength(0);
  });

  it('brings in the entries along with the catalog', async () => {
    const s = await commitImportFile(classifyImport(backup));
    expect(s.entriesAdd).toBe(1);
    const entries = await getAllLogEntries();
    expect(entries.map((e) => e.comment)).toEqual(['lunch']);
  });

  it('imports a catalog file as a catalog', async () => {
    const s = await commitImportFile(classifyImport({ version: 1, catalog }));
    expect(s).toMatchObject({ kind: 'catalog', typesAdd: 1, itemsAdd: 1, entriesAdd: 0 });
  });
});

describe('entries a catalog import would have missed', () => {
  it('restores an entry with no items — a comment on its own', async () => {
    const commentOnly = { ...backup, logs: [{ timestampUtc: '2026-11-29T09:00:00.000Z', typeName: 'Activity', items: [], comment: 'note' }] };
    expect((await previewImportFile(classifyImport(commentOnly))).entriesAdd).toBe(1);
    await commitImportFile(classifyImport(commentOnly));
    expect((await getAllLogEntries()).map((e) => e.comment)).toEqual(['note']);
  });

  it('previews on an empty record without warning about types the backup itself brings', async () => {
    const s = await previewImportFile(classifyImport(backup));
    expect(s.warnings).toEqual([]);
    expect(s.errors).toEqual([]);
  });
});
