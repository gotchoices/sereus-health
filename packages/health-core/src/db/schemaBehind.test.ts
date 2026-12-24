/**
 * What the document layer does on a record whose strand never applied schema 2.
 *
 * This is not a hypothetical. A strand records a new App schema version *before* applying it, and
 * the apply writes the strand's catalog, which needs the cohort whether or not offline mode is on.
 * So a phone that is the only member of a strand founded under schema 1 stays on schema 1 for ever:
 * `log_entry_documents` does not exist, and every statement naming it throws
 * `RelationNotFoundError` from inside Quereus. Observed on an S7 — see
 * `design/specs/mobile/STATUS.md` → "Running the refactored app on an S7 that still held schema v1".
 *
 * The database here is deliberately built WITHOUT the documents table, which is exactly the shape
 * such a device has. Every case below would fail with a raw Quereus error before the guards.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { DocumentsUnavailableError, setStrandHost } from '../sereus/host';
import {
  createEntryDocument,
  deleteEntryDocument,
  getDocumentCounts,
  getEntryDocument,
  getEntryDocuments,
} from './documents';
import { createLogEntry, deleteLogEntry, getLogEntryById } from './logEntries';
import { clearAllData } from './clear';
import { planDocumentCollection } from '../backup/plan';

let db: Database;

/** The same database the other suites use, minus the table schema 2 added. */
async function openAsSchemaOne(state: 'waiting-for-cohort' | 'failed' = 'waiting-for-cohort') {
  db = await openMemoryDatabase();
  await db.exec('drop table log_entry_documents');
  setStrandHost({ database: async () => db, appSchemaState: () => state });
}

async function seedAnEntry(): Promise<string> {
  await db.exec("insert into types (id, name, color, display_order) values ('t1','Activity','#fff',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name) values ('i1','c1','Rice')");
  return createLogEntry({
    timestamp: '2026-08-11T16:12:00.000Z',
    typeId: 't1',
    comment: null,
    items: [{ itemId: 'i1', sourceBundleId: null, quantifiers: [] }],
  });
}

beforeEach(async () => {
  await openAsSchemaOne();
});

describe('a record still on schema 1', () => {
  it('reports no documents rather than throwing', async () => {
    const entryId = await seedAnEntry();
    expect(await getEntryDocuments(entryId)).toEqual([]);
    expect(await getEntryDocument('whatever')).toBeNull();
    expect((await getDocumentCounts([entryId])).size).toBe(0);
  });

  it('refuses to attach, with a sentence naming the reason', async () => {
    const entryId = await seedAnEntry();
    await expect(
      createEntryDocument({ entryId, name: 'lab.pdf', mediaType: 'application/pdf', size: 1, content: 'bafy' }),
    ).rejects.toBeInstanceOf(DocumentsUnavailableError);
  });

  it('still deletes an entry', async () => {
    // The regression this guards: the delete names `log_entry_documents` inside the transaction,
    // so without the guard the statement throws, the transaction rolls back, and an existing
    // install cannot delete an entry at all.
    const entryId = await seedAnEntry();
    await deleteLogEntry(entryId);
    expect(await getLogEntryById(entryId)).toBeNull();
  });

  it('still clears every table it does have', async () => {
    // Same shape of failure, and it would take Replace-mode restore down with it.
    await seedAnEntry();
    await clearAllData();
    expect(await db.get('select count(*) as n from log_entries')).toEqual(expect.objectContaining({ n: 0 }));
    expect(await db.get('select count(*) as n from types')).toEqual(expect.objectContaining({ n: 0 }));
  });

  it('has nothing to collect for a whole-record backup', async () => {
    await seedAnEntry();
    expect(await planDocumentCollection()).toEqual({ total: 0, here: 0, toCollect: 0, bytesToCollect: 0 });
  });

  it('removes a document row by doing nothing', async () => {
    await expect(deleteEntryDocument('anything')).resolves.toBeUndefined();
  });

  it('treats a failed apply the same way, but says so differently', async () => {
    await openAsSchemaOne('failed');
    const entryId = await seedAnEntry();
    expect(await getEntryDocuments(entryId)).toEqual([]);
    await expect(
      createEntryDocument({ entryId, name: 'lab.pdf', mediaType: null, size: 1, content: 'bafy' }),
    ).rejects.toThrow(/failed to move/);
  });
});
