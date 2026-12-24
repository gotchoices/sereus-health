/**
 * Documents in a backup: the scope, the metadata, and what a whole-record backup would cost.
 *
 * The bytes themselves are not here. The core names the documents and says what collecting them
 * would take; putting them in a container is the target's job, because a zip on a phone and a zip
 * under Node are different problems. What IS here is everything a test can hold to.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearStrandHost, setStrandHost } from '../sereus/host';
import { createLogEntry } from '../db/logEntries';
import { createEntryDocument } from '../db/documents';
import { exportBackup } from './index';
import { planDocumentCollection } from './plan';

let db: Database;

// Real references — CIDv1, raw codec, sha2-256 — because `isBlobRef` checks the shape and a
// made-up string takes a different branch than any document the app ever stores.
const REF_A = 'bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti';
const REF_B = 'bafkreig3yg2msah74sgvow25uxddqbabex3f3mh6hysess3w5kmgiv6zqy';

async function seed(): Promise<{ first: string; second: string }> {
  await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name) values ('i1','c1','Rice')");
  const first = await createLogEntry({
    timestamp: '2026-08-11T16:12:00.000Z', typeId: 't1', comment: null,
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [] }],
  });
  const second = await createLogEntry({
    timestamp: '2026-08-10T09:00:00.000Z', typeId: 't1', comment: null,
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [] }],
  });
  return { first, second };
}

beforeEach(async () => {
  clearStrandHost();
  db = await openMemoryDatabase();
  setStrandHost({ database: async () => db });
});

describe('backup scope', () => {
  it('defaults to log history, which names no documents', async () => {
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'a.pdf', mediaType: 'application/pdf', size: 10, content: REF_A });

    const backup = await exportBackup();
    expect(backup.scope).toBe('log-history');
    expect(backup.documents).toBeUndefined();
    expect(backup.logs.every((l) => l.documents === undefined)).toBe(true);
  });

  it('names documents only when the whole record was asked for', async () => {
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'a.pdf', mediaType: 'application/pdf', size: 10, content: REF_A });

    const backup = await exportBackup({ scope: 'whole-record' });
    expect(backup.scope).toBe('whole-record');
    expect(backup.documents).toHaveLength(1);
    expect(backup.documents![0]!.name).toBe('a.pdf');
    expect(backup.documents![0]!.mediaType).toBe('application/pdf');
    expect(backup.documents![0]!.size).toBe(10);
  });

  it('names the archive entry by the contents, not the display name', async () => {
    // `import-export.md`: the display name lives beside the reference, never in the archive path.
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'My Report (final).pdf', mediaType: null, size: 1, content: REF_A });

    const [doc] = (await exportBackup({ scope: 'whole-record' })).documents!;
    expect(doc!.entry).toBe(`documents/${REF_A}`);
    expect(doc!.entry).not.toContain('My Report');
    expect(doc!.entry).not.toContain(' ');
  });

  it('stores the same document once however many entries carry it', async () => {
    const { first, second } = await seed();
    await createEntryDocument({ entryId: first, name: 'shared.pdf', mediaType: null, size: 7, content: REF_A });
    await createEntryDocument({ entryId: second, name: 'shared.pdf', mediaType: null, size: 7, content: REF_A });

    const backup = await exportBackup({ scope: 'whole-record' });
    expect(backup.documents).toHaveLength(1);
    // But both entries still name it.
    expect(backup.logs.filter((l) => l.documents?.includes(`documents/${REF_A}`))).toHaveLength(2);
  });

  it('lets two documents share a display name on one entry', async () => {
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'scan.jpg', mediaType: 'image/jpeg', size: 1, content: REF_A });
    await createEntryDocument({ entryId: first, name: 'scan.jpg', mediaType: 'image/jpeg', size: 2, content: REF_B });

    const backup = await exportBackup({ scope: 'whole-record' });
    expect(backup.documents).toHaveLength(2);
    expect(new Set(backup.documents!.map((d) => d.entry)).size).toBe(2);
  });

  it('gives an empty document list for a record with none', async () => {
    await seed();
    const backup = await exportBackup({ scope: 'whole-record' });
    expect(backup.documents).toEqual([]);
  });

  it('attaches document names to the entry that carries them, and no other', async () => {
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'a.pdf', mediaType: null, size: 1, content: REF_A });

    const backup = await exportBackup({ scope: 'whole-record' });
    const withDocs = backup.logs.filter((l) => l.documents?.length);
    expect(withDocs).toHaveLength(1);
    expect(Date.parse(withDocs[0]!.timestampUtc)).toBe(Date.parse('2026-08-11T16:12:00.000Z'));
  });
});

describe('planDocumentCollection', () => {
  it('reports nothing to collect when there are no documents', async () => {
    await seed();
    expect(await planDocumentCollection()).toEqual({ total: 0, here: 0, toCollect: 0, bytesToCollect: 0 });
  });

  it('counts a document once however many entries carry it', async () => {
    const { first, second } = await seed();
    await createEntryDocument({ entryId: first, name: 'a.pdf', mediaType: null, size: 100, content: REF_A });
    await createEntryDocument({ entryId: second, name: 'a.pdf', mediaType: null, size: 100, content: REF_A });

    expect((await planDocumentCollection()).total).toBe(1);
  });

  it('reports everything as here when there is no strand', async () => {
    // A target with no node cannot fetch and does not need to: a database that is all there is
    // holds everything it names. The caller then shows no advice, which is right.
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'a.pdf', mediaType: null, size: 100, content: REF_A });

    const plan = await planDocumentCollection();
    expect(plan).toEqual({ total: 1, here: 1, toCollect: 0, bytesToCollect: 0 });
  });

  it('counts what a strand says is elsewhere, with its bytes', async () => {
    const { first, second } = await seed();
    await createEntryDocument({ entryId: first, name: 'here.pdf', mediaType: null, size: 10, content: REF_A });
    await createEntryDocument({ entryId: second, name: 'away.pdf', mediaType: null, size: 2048, content: REF_B });

    setStrandHost({
      database: async () => db,
      blobs: () => ({
        stat: async (ref: string) => ({ ref, locality: ref === REF_A ? 'here' : 'elsewhere', heldBytes: 0 }),
      }) as never,
    });

    expect(await planDocumentCollection()).toEqual({ total: 2, here: 1, toCollect: 1, bytesToCollect: 2048 });
  });

  it('errs toward warning when a document’s whereabouts cannot be read', async () => {
    // A surprise part-way through a long collect is worse than an unnecessary warning.
    const { first } = await seed();
    await createEntryDocument({ entryId: first, name: 'a.pdf', mediaType: null, size: 512, content: REF_A });

    setStrandHost({
      database: async () => db,
      blobs: () => ({ stat: async () => { throw new Error('unreachable'); } }) as never,
    });

    expect(await planDocumentCollection()).toEqual({ total: 1, here: 0, toCollect: 1, bytesToCollect: 512 });
  });
});
