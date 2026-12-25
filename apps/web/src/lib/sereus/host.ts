/**
 * This browser, as the core's strand host — the web's version of the phone's registration in
 * `apps/mobile/src/db/index.ts`. Everything a strand offers comes from `record.ts`; the core's own
 * device-local records live beside the node's, in the node-local database (`nodeLocal.ts`).
 *
 * The strand members are read through `browserRecord` each time rather than bound once, because a
 * rebuilt node is a new strand and a bound handle would then be closed.
 */
import { describeThrown } from '@serfab/cadre-core';
import type { Database } from '@quereus/quereus';
import { restorePendingChanges, setStrandHost, createLogger } from '@serfab/health-core';
import { browserRecord } from './record';
import { browserSlot } from './nodeLocal';

const logger = createLogger('Host');

let db: Database | null = null;
let readyPromise: Promise<void> | null = null;

browserRecord.onStrandReplaced(() => {
  db = null;
  readyPromise = null;
});

async function database(): Promise<Database> {
  if (db) return db;
  const next = await browserRecord.database();
  // The strand puts the App schema under `app`; unqualified names resolve there first, as on the phone.
  await next.exec("PRAGMA schema_path = 'app,main'");
  db = next;
  return next;
}

/** Open the record before the first query, then replay any save an earlier visit journaled but never wrote. */
function ready(): Promise<void> {
  readyPromise ??= (async () => {
    await database();
    restorePendingChanges().catch((e) => logger.warn('restoring unsaved changes failed:', e));
  })().catch((e) => {
    readyPromise = null;
    throw e;
  });
  return readyPromise;
}

export function installBrowserHost(): void {
  setStrandHost({
    database,
    ready,
    withBulkWrite: (fn) => browserRecord.withBulkWrite(fn),
    blobs: () => browserRecord.blobs(),
    offlineQueue: () => browserRecord.offlineQueue(),
    appSchemaState: () => browserRecord.appSchemaState(),
    commitDurability: (txId) => browserRecord.commitDurability(txId),
    onStrandReplaced: (h) => browserRecord.onStrandReplaced(h),
    onCommitHeld: (h) => browserRecord.onCommitHeld(h),
    onOfflineStatus: (h) => browserRecord.onOfflineStatus(h),
    slot: (name) => browserSlot(name),
    describeError: (error) => describeThrown(error),
  });
}
