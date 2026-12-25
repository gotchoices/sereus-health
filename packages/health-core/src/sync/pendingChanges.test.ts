/**
 * The background save queue, against a real database.
 *
 * It had no tests while it lived in the phone app: it was bound to AsyncStorage and a build flag, so
 * the only way to run it was a device. In the core it runs here, with no strand (a commit then has
 * nothing to follow, so it settles at once) and the in-memory slots, or a host's own.
 *
 * What these pin is what a user feels: a save is journaled before the editor closes, survives a
 * restart in between, lands in the database, and a refusal is reported rather than lost.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '@quereus/quereus';
import { openMemoryDatabase } from '../testing/memoryDatabase';
import { clearMemorySlots, deviceSlot, setStrandHost } from '../sereus/host';
import { getLogEntryById } from '../db/logEntries';
import { clearAllData } from '../db/clear';
import { withWrite } from './writeLane';
import {
  clearPendingChangesState,
  discardAll,
  dismissChange,
  getPendingChanges,
  onChangeCommitted,
  onChangeFailed,
  restorePendingChanges,
  submitLogChange,
  type EntryIntent,
} from './pendingChanges';
import type { EntryDraft } from './entryDraft';
import { createLiveModel, createMockModel } from '../model/index';

let db: Database;

const draft = (over: Partial<EntryDraft> = {}): EntryDraft => ({
  timestamp: '2026-03-01T12:00:00.000Z',
  typeId: 't1',
  comment: 'lunch',
  items: [{ id: 'i1', isBundle: false, values: {} }],
  ...over,
});

/** Resolve when `predicate` holds, polling the store; the queue runs in the background. */
async function until(predicate: () => boolean, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for the queue');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** Hold the write lane shut until the returned function is called. */
function blockLane(): () => void {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  void withWrite(() => gate);
  return release;
}

const state = (entryId: string) =>
  getPendingChanges().find((c) => c.intent.kind !== 'other' && c.intent.entryId === entryId)?.state;

beforeEach(async () => {
  clearPendingChangesState();
  clearMemorySlots();
  db = await openMemoryDatabase();
  await db.exec("insert into types (id, name, display_order) values ('t1','Activity',1)");
  await db.exec("insert into categories (id, type_id, name) values ('c1','t1','Eating')");
  await db.exec("insert into items (id, category_id, name) values ('i1','c1','Rice')");
});

afterEach(async () => {
  await discardAll();
});

describe('submitting a change', () => {
  it('journals the change before the write runs, so it survives the editor closing', async () => {
    const release = blockLane();
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    // Submit returned while the write is still waiting in the lane: the journal already holds it.
    const journal = JSON.parse((await deviceSlot('pendingLogChanges').load())!);
    expect(journal.map((r: { intent: EntryIntent }) => r.intent.kind === 'delete' ? null : r.intent.entryId)).toEqual(['e1']);
    expect(state('e1')).toBe('saving');
    release();
    await until(() => state('e1') === 'done');
  });

  it('writes a create into the database', async () => {
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    await until(() => state('e1') === 'done');
    const row = await getLogEntryById('e1');
    expect(row?.comment).toBe('lunch');
    expect(row?.items.map((i) => i.id)).toEqual(['i1']);
  });

  it('empties the journal once the change has committed', async () => {
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    await until(() => state('e1') === 'done');
    // The records are rewritten asynchronously after each step; wait for the journal to empty.
    let journal: unknown[] = ['not yet read'];
    const deadline = Date.now() + 2000;
    while (journal.length && Date.now() < deadline) {
      journal = JSON.parse((await deviceSlot('pendingLogChanges').load()) ?? '[]');
      if (journal.length) await new Promise((r) => setTimeout(r, 5));
    }
    expect(journal).toEqual([]);
  });

  it('applies an update and a delete', async () => {
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    await submitLogChange({ kind: 'update', entryId: 'e1', draft: draft({ comment: 'dinner' }) });
    await until(() => getPendingChanges().every((c) => c.state === 'done'));
    expect((await getLogEntryById('e1'))?.comment).toBe('dinner');
    await submitLogChange({ kind: 'delete', entryId: 'e1' });
    await until(() => getPendingChanges().every((c) => c.state === 'done'));
    expect(await getLogEntryById('e1')).toBeNull();
  });

  it('tells listeners when the row can be read', async () => {
    const seen: string[] = [];
    onChangeCommitted((c) => seen.push(c.entryId));
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    await until(() => seen.length === 1);
    expect(seen).toEqual(['e1']);
  });
});

describe('a refused change', () => {
  it('is reported as failed, with a reason, and kept until dismissed', async () => {
    const failures: string[] = [];
    onChangeFailed((c) => failures.push(c.error ?? ''));
    // A type that does not exist: the foreign key refuses the insert.
    await submitLogChange({ kind: 'create', entryId: 'bad', draft: draft({ typeId: 'no-such-type' }) });
    await until(() => state('bad') === 'failed');
    expect(failures).toHaveLength(1);
    expect(failures[0].length).toBeGreaterThan(0);
    const key = getPendingChanges().find((c) => c.state === 'failed')!.key;
    dismissChange(key);
    expect(getPendingChanges().some((c) => c.state === 'failed')).toBe(false);
  });

  it('does not stop the changes queued behind it', async () => {
    await submitLogChange({ kind: 'create', entryId: 'bad', draft: draft({ typeId: 'no-such-type' }) });
    await submitLogChange({ kind: 'create', entryId: 'good', draft: draft() });
    await until(() => state('good') === 'done');
    expect(await getLogEntryById('good')).not.toBeNull();
  });
});

describe('after a restart', () => {
  it('replays a change that was journaled but never committed', async () => {
    // As the last run left it: in the journal, never written.
    await deviceSlot('pendingLogChanges').save(JSON.stringify([
      { key: 'k1', intent: { kind: 'create', entryId: 'e9', draft: draft({ comment: 'from last run' }) }, queuedAt: 1 },
    ]));
    await restorePendingChanges();
    await until(() => state('e9') === 'done');
    expect((await getLogEntryById('e9'))?.comment).toBe('from last run');
  });

  it('skips a journaled create whose entry already landed', async () => {
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft({ comment: 'first' }) });
    await until(() => state('e1') === 'done');
    clearPendingChangesState();
    await deviceSlot('pendingLogChanges').save(JSON.stringify([
      { key: 'k1', intent: { kind: 'create', entryId: 'e1', draft: draft({ comment: 'second' }) }, queuedAt: 1 },
    ]));
    await restorePendingChanges();
    await new Promise((r) => setTimeout(r, 50));
    expect((await getLogEntryById('e1'))?.comment).toBe('first');
  });

  it('starts empty when nothing was left', async () => {
    await restorePendingChanges();
    expect(getPendingChanges()).toEqual([]);
  });
});

describe('dropping everything', () => {
  it('writes nothing for a change still waiting when discarded', async () => {
    const release = blockLane();
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    await discardAll();
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(await getLogEntryById('e1')).toBeNull();
    expect(getPendingChanges()).toEqual([]);
  });

  it('clearAllData drops queued saves first, so none writes back into the cleared record', async () => {
    const release = blockLane();
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    const cleared = clearAllData();
    release();
    await cleared;
    await new Promise((r) => setTimeout(r, 50));
    expect(await getLogEntryById('e1')).toBeNull();
  });
});

describe('where the records are kept', () => {
  it('uses the slots the host provides, by name', async () => {
    const written = new Map<string, string>();
    setStrandHost({
      database: async () => db,
      slot: (name) => ({ load: async () => written.get(name), save: async (t) => { written.set(name, t); } }),
    });
    await submitLogChange({ kind: 'create', entryId: 'e1', draft: draft() });
    await until(() => state('e1') === 'done');
    await until(() => written.has('queuedLogChanges'));
    expect([...written.keys()].sort()).toEqual(['pendingLogChanges', 'queuedLogChanges']);
  });
});

describe('through the model', () => {
  it('saves on the live model', async () => {
    await createLiveModel().entryEditor.submit({ kind: 'create', entryId: 'm1', draft: draft() });
    await until(() => state('m1') === 'done');
    expect(await getLogEntryById('m1')).not.toBeNull();
  });

  it('accepts and forgets on the mock model, touching nothing', async () => {
    await createMockModel(() => 'happy').entryEditor.submit({ kind: 'create', entryId: 'm2', draft: draft() });
    await new Promise((r) => setTimeout(r, 50));
    expect(getPendingChanges()).toEqual([]);
    expect(await getLogEntryById('m2')).toBeNull();
  });
});
