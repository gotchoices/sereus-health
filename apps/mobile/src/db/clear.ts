/**
 * Clearing the database, plus the one thing the core cannot do for itself.
 *
 * The clear is `@serfab/health-core`'s. Draining the pending-save queue first is this app's
 * concern: those changes live in `sync/pendingChanges`, not in the database, and a save still
 * queued would write straight back into what was just cleared.
 */
import { clearAllData as clearDatabase } from '@serfab/health-core';
import { discardAll } from '../sync/pendingChanges';

export const clearAllData = async (): Promise<void> => {
  await discardAll();
  return clearDatabase();
};
