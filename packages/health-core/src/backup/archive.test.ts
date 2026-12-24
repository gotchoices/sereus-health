/**
 * A whole-record archive, end to end: a real database, a fake blob service, and the system
 * `unzip` reading what came out.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost, setStrandHost } from '../sereus/host';
import { createLogEntry } from '../db/logEntries';
import { createEntryDocument } from '../db/documents';
import { exportBackup } from './index';
import { DocumentUnavailableForBackupError, needsArchive, writeWholeRecordArchive } from './archive';

const REF_A = 'bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti';
const REF_B = 'bafkreig3yg2msah74sgvow25uxddqbabex3f3mh6hysess3w5kmgiv6zqy';
const PDF_A = 'PDF-A contents';
const PDF_B = 'PDF-B contents';

let db: Database;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** A blob service that serves two documents in chunks, and fails for anything else. */
function fakeBlobs(failing = new Set<string>()) {
  const bodies = new Map([[REF_A, PDF_A], [REF_B, PDF_B]]);
  return () => ({
    read(ref: string) {
      if (failing.has(ref)) throw new Error('unreachable');
      const text = bodies.get(ref);
      if (text === undefined) throw new Error('no such blob');
      const enc = new TextEncoder();
      // Delivered in two pieces, as a real read would be.
      return (async function* () {
        yield enc.encode(text.slice(0, 4));
        yield enc.encode(text.slice(4));
      })();
    },
    stat: async (ref: string) => ({ ref, locality: 'here', heldBytes: 0 }),
  }) as never;
}

async function seedWithDocuments(): Promise<void> {
  await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name) values ('i1','c1','Rice')");
  const entry = await createLogEntry({
    timestamp: '2026-08-11T16:12:00.000Z', typeId: 't1', comment: null,
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [] }],
  });
  await createEntryDocument({ entryId: entry, name: 'lab.pdf', mediaType: 'application/pdf', size: PDF_A.length, content: REF_A });
  await createEntryDocument({ entryId: entry, name: 'scan.pdf', mediaType: 'application/pdf', size: PDF_B.length, content: REF_B });
}

async function toFile(chunks: AsyncGenerator<Uint8Array>): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'health-arc-'));
  dirs.push(dir);
  const parts: Uint8Array[] = [];
  for await (const c of chunks) parts.push(c);
  const out = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of parts) { out.set(c, at); at += c.length; }
  const path = join(dir, 'backup.zip');
  writeFileSync(path, out);
  return path;
}

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
  setStrandHost({ database: async () => db, blobs: fakeBlobs() });
});

describe('whole-record archive', () => {
  it('holds the manifest and every document', async () => {
    await seedWithDocuments();
    const backup = await exportBackup({ scope: 'whole-record' });
    const manifest = new TextEncoder().encode('version: 1\n');
    const path = await toFile(writeWholeRecordArchive(backup, manifest));

    expect(execFileSync('unzip', ['-t', path], { encoding: 'utf8' })).toContain('No errors detected');
    const listing = execFileSync('unzip', ['-Z', '-1', path], { encoding: 'utf8' }).trim().split('\n');
    expect(listing).toContain('backup.yaml');
    expect(listing).toContain(`documents/${REF_A}`);
    expect(listing).toContain(`documents/${REF_B}`);
  });

  it('gives each document back byte for byte', async () => {
    await seedWithDocuments();
    const backup = await exportBackup({ scope: 'whole-record' });
    const path = await toFile(writeWholeRecordArchive(backup, new TextEncoder().encode('version: 1\n')));

    expect(execFileSync('unzip', ['-p', path, `documents/${REF_A}`], { encoding: 'utf8' })).toBe(PDF_A);
    expect(execFileSync('unzip', ['-p', path, `documents/${REF_B}`], { encoding: 'utf8' })).toBe(PDF_B);
  });

  it('puts the target’s own manifest bytes in, unchanged', async () => {
    // The core does not serialise: the archive carries exactly what the app would have written on
    // its own, so a backup inside an archive and one beside it are the same file.
    await seedWithDocuments();
    const yaml = 'version: 1\nscope: whole-record\n# the app’s own bytes\n';
    const backup = await exportBackup({ scope: 'whole-record' });
    const path = await toFile(writeWholeRecordArchive(backup, new TextEncoder().encode(yaml)));
    expect(execFileSync('unzip', ['-p', path, 'backup.yaml'], { encoding: 'utf8' })).toBe(yaml);
  });

  it('stops rather than writing an archive with a hole in it', async () => {
    // `import-export.md`: a document whose bytes cannot be reached is NEVER silently omitted.
    await seedWithDocuments();
    setStrandHost({ database: async () => db, blobs: fakeBlobs(new Set([REF_B])) });
    const backup = await exportBackup({ scope: 'whole-record' });

    await expect(toFile(writeWholeRecordArchive(backup, new TextEncoder().encode('version: 1\n'))))
      .rejects.toThrow(DocumentUnavailableForBackupError);
  });

  it('names the document the user would recognise when one cannot be read', async () => {
    await seedWithDocuments();
    setStrandHost({ database: async () => db, blobs: fakeBlobs(new Set([REF_B])) });
    const backup = await exportBackup({ scope: 'whole-record' });
    await expect(toFile(writeWholeRecordArchive(backup, new TextEncoder().encode('x'))))
      .rejects.toThrow(/scan\.pdf/);
  });
});

describe('needsArchive', () => {
  it('is false for a record with no documents, so the backup stays a readable file', async () => {
    await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
    expect(needsArchive(await exportBackup({ scope: 'whole-record' }))).toBe(false);
  });

  it('is false for a log-history backup however many documents exist', async () => {
    await seedWithDocuments();
    expect(needsArchive(await exportBackup({ scope: 'log-history' }))).toBe(false);
  });

  it('is true once there is something to carry', async () => {
    await seedWithDocuments();
    expect(needsArchive(await exportBackup({ scope: 'whole-record' }))).toBe(true);
  });
});
