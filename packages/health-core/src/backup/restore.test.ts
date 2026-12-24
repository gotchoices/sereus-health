/**
 * Archive in, archive out: export a whole record, clear the database, restore from the file.
 *
 * This is the test the portability contract needs most and the one that was impossible while any
 * of it lived in the app. The archive is written to a real file and read back through a `ReadAt`
 * over `fs`, which is the same seam the phone implements over RNFS — so the path under test is the
 * path that ships, not a simulation of it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeSync, mkdtempSync, openSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost, setStrandHost } from '../sereus/host';
import { createLogEntry, getAllLogEntries } from '../db/logEntries';
import { createEntryDocument, getEntryDocuments } from '../db/documents';
import { exportBackup, importBackup } from './index';
import { openArchive, restoreArchiveDocuments, writeWholeRecordArchive, ArchiveMissingManifestError } from './archive';
import { CompressedArchiveError, NotAnArchiveError, type ReadAt } from './unzip';
import { writeZip } from './zip';

const PDF_A = 'PDF-A: the lab report contents';
const PDF_B = 'PDF-B: a second scan';

let db: Database;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/**
 * A blob service that actually stores what it is given, keyed by a hash of the bytes.
 *
 * Content addressing is what makes restore idempotent, so a fake that handed out fresh ids each
 * time would make these tests pass for the wrong reason.
 */
function storingBlobs() {
  const store = new Map<string, Uint8Array>();
  const refOf = (bytes: Uint8Array): string => {
    let h = 0x811c9dc5;
    for (const b of bytes) { h = (h ^ b) >>> 0; h = Math.imul(h, 0x01000193) >>> 0; }
    return `bafkrei${h.toString(36).padStart(8, '0')}`;
  };
  return {
    service: () => ({
      async put(source: AsyncIterable<Uint8Array>) {
        const parts: Uint8Array[] = [];
        let total = 0;
        for await (const c of source) { parts.push(c); total += c.length; }
        const all = new Uint8Array(total);
        let at = 0;
        for (const p of parts) { all.set(p, at); at += p.length; }
        const ref = refOf(all);
        store.set(ref, all);
        return { ref, size: all.length };
      },
      read(ref: string) {
        const bytes = store.get(ref);
        if (!bytes) throw new Error('no such blob');
        return (async function* () { yield bytes; })();
      },
      stat: async (ref: string) => ({ ref, locality: 'here', heldBytes: 0 }),
    }) as never,
    refOf,
    store,
  };
}

let blobs = storingBlobs();

function readerFor(path: string): { read: ReadAt; size: number } {
  const size = statSync(path).size;
  const read: ReadAt = async (offset, length) => {
    const fd = openSync(path, 'r');
    try {
      const buf = Buffer.alloc(length);
      const got = readSync(fd, buf, 0, length, offset);
      return new Uint8Array(buf.subarray(0, got));
    } finally { closeSync(fd); }
  };
  return { read, size };
}

async function toFile(chunks: AsyncGenerator<Uint8Array>, name = 'backup.zip'): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'health-restore-'));
  dirs.push(dir);
  const parts: Uint8Array[] = [];
  for await (const c of chunks) parts.push(c);
  const all = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  const path = join(dir, name);
  writeFileSync(path, all);
  return path;
}

async function seed(): Promise<void> {
  await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name) values ('i1','c1','Rice')");
  const entry = await createLogEntry({
    timestamp: '2026-08-11T16:12:00.000Z', typeId: 't1', comment: 'with dinner',
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [] }],
  });
  const enc = new TextEncoder();
  const a = await blobs.service().put!((async function* () { yield enc.encode(PDF_A); })());
  const b = await blobs.service().put!((async function* () { yield enc.encode(PDF_B); })());
  await createEntryDocument({ entryId: entry, name: 'lab.pdf', mediaType: 'application/pdf', size: PDF_A.length, content: a.ref });
  await createEntryDocument({ entryId: entry, name: 'scan.pdf', mediaType: 'application/pdf', size: PDF_B.length, content: b.ref });
}

beforeEach(async () => {
  clearStrandHost();
  blobs = storingBlobs();
  db = await openMemoryDatabase();
  setStrandHost({ database: async () => db, blobs: blobs.service });
});

async function wipeEntries(): Promise<void> {
  await db.exec('delete from log_entry_documents');
  await db.exec('delete from log_entry_quantifier_values');
  await db.exec('delete from log_entry_items');
  await db.exec('delete from log_entries');
}

describe('restoring a whole-record archive', () => {
  it('brings the entries and their documents back', async () => {
    await seed();
    const backup = await exportBackup({ scope: 'whole-record' });
    const path = await toFile(writeWholeRecordArchive(backup, JSON.stringify(backup)));

    await wipeEntries();
    expect(await getAllLogEntries()).toHaveLength(0);

    const { read, size } = readerFor(path);
    const archive = await openArchive(read, size);
    const restored = JSON.parse(archive.manifest);
    await importBackup(restored, { mode: 'merge' });
    const result = await restoreArchiveDocuments(archive, restored, read);

    expect(result.errors).toEqual([]);
    expect(result.added).toBe(2);
    const entries = await getAllLogEntries();
    expect(entries).toHaveLength(1);
    const docs = await getEntryDocuments(entries[0]!.id);
    expect(docs.map((d) => d.name).sort()).toEqual(['lab.pdf', 'scan.pdf']);
  });

  it('gives the document bytes back unchanged', async () => {
    await seed();
    const backup = await exportBackup({ scope: 'whole-record' });
    const path = await toFile(writeWholeRecordArchive(backup, JSON.stringify(backup)));
    await wipeEntries();
    blobs.store.clear(); // the bytes exist only in the archive now

    const { read, size } = readerFor(path);
    const archive = await openArchive(read, size);
    const restored = JSON.parse(archive.manifest);
    await importBackup(restored, { mode: 'merge' });
    await restoreArchiveDocuments(archive, restored, read);

    const entries = await getAllLogEntries();
    const docs = await getEntryDocuments(entries[0]!.id);
    const dec = new TextDecoder();
    const got: string[] = [];
    for (const doc of docs) {
      const parts: Uint8Array[] = [];
      for await (const c of (blobs.service() as never as { read(r: string): AsyncIterable<Uint8Array> }).read(doc.content!)) parts.push(c);
      got.push(dec.decode(parts[0]));
    }
    expect(got.sort()).toEqual([PDF_A, PDF_B].sort());
  });

  it('is idempotent: restoring twice adds nothing the second time', async () => {
    // The archive entry is a content address, so a document already present produces the same
    // reference when put again and the existing row is left alone.
    await seed();
    const backup = await exportBackup({ scope: 'whole-record' });
    const path = await toFile(writeWholeRecordArchive(backup, JSON.stringify(backup)));
    const { read, size } = readerFor(path);
    const archive = await openArchive(read, size);
    const restored = JSON.parse(archive.manifest);

    const first = await restoreArchiveDocuments(archive, restored, read);
    const second = await restoreArchiveDocuments(archive, restored, read);
    expect(first.added + first.skipped).toBe(2);
    expect(second.added).toBe(0);
    expect(second.skipped).toBe(2);
  });

  it('reports a document the manifest names but the archive does not contain', async () => {
    // A backup with a hole in it must announce itself rather than restore quietly short.
    await seed();
    const backup = await exportBackup({ scope: 'whole-record' });
    // An archive holding the manifest alone.
    const path = await toFile(writeZip([{
      name: 'backup.yaml',
      size: JSON.stringify(backup).length,
      bytes: [new TextEncoder().encode(JSON.stringify(backup))],
    }]));
    await wipeEntries();

    const { read, size } = readerFor(path);
    const archive = await openArchive(read, size);
    const restored = JSON.parse(archive.manifest);
    await importBackup(restored, { mode: 'merge' });
    const result = await restoreArchiveDocuments(archive, restored, read);

    expect(result.added).toBe(0);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.join(' ')).toContain('lab.pdf');
  });
});

describe('opening something that is not a backup', () => {
  it('says so for a file that is not a zip at all', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'health-restore-'));
    dirs.push(dir);
    const path = join(dir, 'notes.txt');
    writeFileSync(path, 'just some text, definitely not an archive');
    const { read, size } = readerFor(path);
    await expect(openArchive(read, size)).rejects.toThrow(NotAnArchiveError);
  });

  it('says so for a zip with no manifest in it', async () => {
    const path = await toFile(writeZip([{ name: 'something.txt', size: 2, bytes: [new Uint8Array([65, 66])] }]));
    const { read, size } = readerFor(path);
    await expect(openArchive(read, size)).rejects.toThrow(ArchiveMissingManifestError);
  });

  it('names the problem when an archive was re-compressed by another tool', async () => {
    // Health writes STORED. A desktop tool that unzipped and re-zipped produces DEFLATE, which
    // this cannot read — and should say that, not hand back wrong bytes.
    const dir = mkdtempSync(join(tmpdir(), 'health-restore-'));
    dirs.push(dir);
    const path = join(dir, 'deflated.zip');
    const { execFileSync } = await import('node:child_process');
    const inner = join(dir, 'backup.yaml');
    writeFileSync(inner, 'version: 1\n'.repeat(50)); // compressible, so zip really deflates it
    execFileSync('zip', ['-j', '-9', path, inner], { stdio: 'ignore' });

    const { read, size } = readerFor(path);
    await expect(openArchive(read, size)).rejects.toThrow(CompressedArchiveError);
  });
});
