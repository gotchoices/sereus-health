/**
 * The document query layer, against a real database.
 *
 * None of this could be tested before: it lived inside the React Native app, so the only way to
 * run it was to build an APK, install it on a device and tap through the UI. The bug these would
 * have caught earliest — a cache file named by row id rather than display name — was found that
 * slow way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearDatabaseProvider } from './provider';
import {
  createEntryDocument,
  deleteEntryDocument,
  getDocumentCounts,
  getEntryDocument,
  getEntryDocuments,
} from './documents';
import { createLogEntry } from './logEntries';

let db: Database;

/** A type, a category and an item, so entries have something valid to reference. */
async function seedCatalog(): Promise<string> {
  await db.exec("insert into types (id, name, color, display_order) values ('t1','Activity','#fff',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name) values ('i1','c1','Rice')");
  return 't1';
}

async function anEntry(typeId: string, when = '2026-08-11T16:12:00.000Z'): Promise<string> {
  return createLogEntry({
    timestamp: when,
    typeId,
    comment: null,
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [] }],
  });
}

beforeEach(async () => {
  clearDatabaseProvider();
  db = await openMemoryDatabase();
});

describe('documents on an entry', () => {
  it('round-trips every field it was given', async () => {
    const entryId = await anEntry(await seedCatalog());
    const id = await createEntryDocument({
      entryId,
      name: 'lab-report.pdf',
      mediaType: 'application/pdf',
      size: 698,
      content: 'bafkreiabcdefghijklmnopqrstuvwxyz234567',
    });

    const doc = await getEntryDocument(id);
    expect(doc).not.toBeNull();
    expect(doc!.entryId).toBe(entryId);
    expect(doc!.name).toBe('lab-report.pdf');
    expect(doc!.mediaType).toBe('application/pdf');
    expect(doc!.size).toBe(698);
    expect(doc!.content).toBe('bafkreiabcdefghijklmnopqrstuvwxyz234567');
    expect(Date.parse(doc!.addedAt)).not.toBeNaN();
  });

  it('allows two documents with the same display name on one entry', async () => {
    // `domain/documents.md`: names are not unique within an entry and nothing is overwritten.
    // Two scans of the same report, or two pages photographed in turn, legitimately collide.
    const entryId = await anEntry(await seedCatalog());
    await createEntryDocument({ entryId, name: 'scan.jpg', mediaType: 'image/jpeg', size: 10, content: 'ref-a' });
    await createEntryDocument({ entryId, name: 'scan.jpg', mediaType: 'image/jpeg', size: 20, content: 'ref-b' });

    const docs = await getEntryDocuments(entryId);
    expect(docs).toHaveLength(2);
    expect(docs.map((d) => d.content).sort()).toEqual(['ref-a', 'ref-b']);
  });

  it('counts documents per entry and omits entries that have none', async () => {
    const typeId = await seedCatalog();
    const withDocs = await anEntry(typeId, '2026-08-11T10:00:00.000Z');
    const without = await anEntry(typeId, '2026-08-11T11:00:00.000Z');
    await createEntryDocument({ entryId: withDocs, name: 'a.pdf', mediaType: null, size: 1, content: 'r1' });
    await createEntryDocument({ entryId: withDocs, name: 'b.pdf', mediaType: null, size: 1, content: 'r2' });

    const counts = await getDocumentCounts([withDocs, without]);
    expect(counts.get(withDocs)).toBe(2);
    // Absent, not zero — History reads a missing key as "no paperclip".
    expect(counts.has(without)).toBe(false);
  });

  it('asks the database nothing when given no entries', async () => {
    expect((await getDocumentCounts([])).size).toBe(0);
  });

  it('removes one document and leaves the entry and its siblings alone', async () => {
    const entryId = await anEntry(await seedCatalog());
    const doomed = await createEntryDocument({ entryId, name: 'wrong.pdf', mediaType: null, size: 1, content: 'r1' });
    await createEntryDocument({ entryId, name: 'right.pdf', mediaType: null, size: 1, content: 'r2' });

    await deleteEntryDocument(doomed);

    expect(await getEntryDocument(doomed)).toBeNull();
    const left = await getEntryDocuments(entryId);
    expect(left.map((d) => d.name)).toEqual(['right.pdf']);
    expect(await db.get('select count(*) as n from log_entries')).toEqual({ n: 1 });
  });

  it('returns an empty list for an entry with no documents', async () => {
    const entryId = await anEntry(await seedCatalog());
    expect(await getEntryDocuments(entryId)).toEqual([]);
  });
});
