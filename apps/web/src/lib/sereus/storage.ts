/**
 * The browser's storage for health's edge node: one IndexedDB database per cadre-core storage scope.
 *
 * Adapted from the reference web app (ser/sereus/packages/reference-app-web/src/lib/strand-storage.ts;
 * the why of each rule is in ser/sereus/docs/platforms/browser.md → Storage). What differs is only the
 * names: every database is `health-<key>`, so health's record and any other Sereus app served from the
 * same origin cannot open each other's data.
 *
 * - cadre-core asks for storage by scope key — `controlStorageScope(partyId)` for the control
 *   database, the strand id for each strand. Every key is within `[a-z0-9._-]`, so it is concatenated
 *   into the database name without escaping.
 * - A scope's database opens on first use, with one handle and one set of stores per key until the
 *   edge node's stop closes them: each store serves its unflushed writes from memory, and a second
 *   set over the same handle would not see them.
 * - A strand's offline journal is that scope's own `kv`, never a second store over its handle.
 *
 * Names are a persistence contract: renaming one orphans every browser's record.
 */
import { indexedDbNodeStorage, openOptimysticWebDb, type OptimysticWebDBHandle } from '@optimystic/db-p2p-storage-web';
import type { IKVStore, OpenNodeStorage } from '@optimystic/db-p2p';

/** Database-name prefix; one database per scope key. */
export const DB_PREFIX = 'health-';

/**
 * The key of the database holding this browser's node-local records: its identity and owner key, the
 * saved start, and the core's own slots (`nodeLocal.ts`). Not a cadre-core scope — it is read before
 * the party is known, since it is what names the party. No scope key can be `node-local`: the
 * control scope begins `control-` and a strand id is a UUID.
 */
export const NODE_LOCAL_KEY = 'node-local';

const handles = new Map<string, OptimysticWebDBHandle>();
const storages = new Map<string, OpenNodeStorage>();
/** Opens in flight, so two first uses of one key (a strand's read and its write) share one open. */
const opening = new Map<string, Promise<OptimysticWebDBHandle>>();

/** The open handle for `key`, opening its database on first use. */
export async function openHandle(key: string): Promise<OptimysticWebDBHandle> {
  const open = handles.get(key);
  if (open) return open;
  const inFlight = opening.get(key);
  if (inFlight) return inFlight;
  const pending = openOptimysticWebDb(DB_PREFIX + key);
  opening.set(key, pending);
  try {
    const handle = await pending;
    handles.set(key, handle);
    return handle;
  } finally {
    opening.delete(key);
  }
}

/** All of `key`'s node storage over its handle: `EdgeNodeStorage.nodeStorage`. */
export async function openNodeStorage(key: string): Promise<OpenNodeStorage> {
  const handle = await openHandle(key);
  let storage = storages.get(key);
  if (!storage) {
    // Synchronous after the await, so two first uses of one key cannot both open a set of stores.
    storage = indexedDbNodeStorage(handle);
    storages.set(key, storage);
  }
  return storage;
}

/** A strand's offline journal: that scope's own `kv` (`EdgeNodeStorage.offlineJournal`). */
export async function openJournal(key: string): Promise<IKVStore> {
  return (await openNodeStorage(key)).kv;
}

/**
 * Close every handle and drop the caches: `EdgeNodeStorage.close`. Each scope's stores commit what
 * they hold before its handle closes. The node-local database closes too; the next read reopens it.
 */
export async function closeStores(): Promise<void> {
  await Promise.allSettled([...opening.values()]);
  const open = [...handles.values()];
  handles.clear();
  const stores = [...storages.values()];
  storages.clear();
  for (const storage of stores) await closeLogged(storage);
  for (const handle of open) handle.close();
}

async function closeLogged(closable: { close?(): Promise<void> }): Promise<void> {
  try {
    await closable.close?.();
  } catch (err) {
    console.warn('[health] closing a node storage failed:', err);
  }
}

/**
 * Another tab of this site holds the database open, so the browser will delete it only once that tab
 * closes. Thrown instead of waiting, which could be for as long as the other tab runs.
 */
export class StoreDeleteBlockedError extends Error {
  constructor(readonly key: string) {
    super(`The database ${DB_PREFIX + key} is open in another tab of this site; it is deleted once that tab closes`);
    this.name = 'StoreDeleteBlockedError';
  }
}

const blockedDeletes = new Set<string>();

/** Delete `key`'s database, closing this page's stores and handle on it first: `EdgeNodeStorage.destroyScope`. */
export async function deleteStore(key: string): Promise<void> {
  if (blockedDeletes.has(key)) throw new StoreDeleteBlockedError(key);
  const inFlight = opening.get(key);
  if (inFlight) await inFlight.catch(() => undefined);
  const storage = storages.get(key);
  storages.delete(key);
  if (storage) await closeLogged(storage);
  handles.get(key)?.close();
  handles.delete(key);
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_PREFIX + key);
    request.onsuccess = () => {
      blockedDeletes.delete(key);
      resolve();
    };
    request.onerror = () => {
      blockedDeletes.delete(key);
      reject(request.error ?? new Error(`Deleting the database ${DB_PREFIX + key} failed`));
    };
    request.onblocked = () => {
      blockedDeletes.add(key);
      reject(new StoreDeleteBlockedError(key));
    };
  });
}
