import { withWrite } from '../sync/writeLane';
import { discardAll } from '../sync/pendingChanges';
import { getDatabase, newSchemaState } from '../sereus/host';

// Child → parent order so foreign keys stay satisfied at every step.
// (Plain full-table DELETEs are safe on Quereus ≥4.3.1 — the scanning-DELETE
// tree-mutation bug that once affected these is fixed.)
const CLEAR_ORDER = [
  // Documents first: their rows reference log_entries, so deleting entries before them would
  // violate the foreign key. (Missing until 2026-12-23 — added with the table, not when it
  // landed, which Replace-mode restore would have hit.)
  'log_entry_documents',
  'log_entry_quantifier_values',
  'log_entry_items',
  'log_entries',
  'bundle_members',
  'bundles',
  'item_quantifiers',
  'items',
  'categories',
  'types',
] as const;

/**
 * Clear all application data (taxonomy + bundles + logs) from the live database,
 * leaving the schema and the optimystic strand/session intact — unlike the
 * dev-only `resetDatabaseForDev`, which destroys the LevelDB stores and requires
 * a relaunch. Used by backup **Replace** mode (clear, then import) so the restore
 * can run in the same session.
 */
async function clearAllDataTx(): Promise<void> {
  const db = await getDatabase();
  await db.exec('BEGIN');
  try {
    // A strand still on schema 1 has no `log_entry_documents` to clear, and naming it would fail
    // the whole clear — taking Replace-mode restore with it.
    const documentsExist = newSchemaState() === 'ready';
    for (const table of CLEAR_ORDER) {
      if (table === 'log_entry_documents' && !documentsExist) continue;
      await db.exec(`DELETE FROM ${table}`);
    }
    await db.exec('COMMIT');
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * `clearAllData`, serialized with every other write — after dropping every save still queued.
 *
 * Queued saves are drained first: a save still waiting in the write lane would otherwise write
 * straight back into the cleared database. That used to be each target's job, because the queue
 * lived in the phone app; it moved into the core (2026-12-25), so the clear does it for every target.
 */
export async function clearAllData(): Promise<void> {
  await discardAll();
  return withWrite(() => clearAllDataTx());
}
