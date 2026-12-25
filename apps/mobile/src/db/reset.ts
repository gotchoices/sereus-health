import AsyncStorage from '@react-native-async-storage/async-storage';

import { createLogger } from '@serfab/health-core';
import { USE_OPTIMYSTIC } from './config';
import { closeDatabase } from './index';
import { resetInitializationState } from './init';
import { controlStorageScope } from '@serfab/cadre-core';
import { cadreService } from '../services/CadreService';
import { healthStrandKey, PHONE_NODE_NAMES } from '../services/cadreNames';

/** Set once a catalog has been seen, so later launches skip the onboarding gate (App.tsx). */
export const CATALOG_SET_UP_KEY = '@health/catalogSetUp';

const logger = createLogger('DB Reset');

/**
 * Dev-only: reset the database.
 *
 * Optimystic mode: stops the phone node (which closes every database it opened), then destroys
 *                  the party's control and health-strand databases and the node-local database,
 *                  which holds the saved start.  The identity and owner key stay in the secure
 *                  store, so the next launch founds a new party under the same peer id.
 * Quereus-LevelDB mode: closes DB, destroys per-table LevelDB store files.
 */
export async function resetDatabaseForDev(): Promise<void> {
  if (!__DEV__) {
    throw new Error('resetDatabaseForDev is dev-only');
  }

  logger.info('Resetting database (dev-only)...');

  await closeDatabase();
  resetInitializationState();
  await AsyncStorage.removeItem(CATALOG_SET_UP_KEY);

  if (USE_OPTIMYSTIC) {
    // Read what names the databases before stopping: the party (saved start) and its strand.
    const partyId = cadreService.partyId ?? (await cadreService.phoneNode.loadSavedStart())?.options.partyId;
    const strandId = partyId ? await cadreService.phoneNode.nodeLocalRecords().get(healthStrandKey(partyId)) : undefined;
    await cadreService.stop();
    await AsyncStorage.multiRemove([
      '@health/cadronPreferences', // src/cadre/client.ts
      '@sereus/connectionsSnapshot', // the cadre screen's snapshot before cadre-client (2026-12)
      // Builds before the phone node (2026-12).
      '@sereus/partyId',
      '@sereus/healthStrandId',
      '@sereus/healthStrandFounded',
      '@sereus/healthStrandType',
      '@sereus/bootstrapNodes',
    ]);

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LevelDB } = require('@optimystic/rn-leveldb');
    const dbNames: string[] = [PHONE_NODE_NAMES.nodeLocalDb];
    if (partyId) dbNames.push(`${PHONE_NODE_NAMES.storagePrefix}${controlStorageScope(partyId)}`);
    if (strandId) dbNames.push(`${PHONE_NODE_NAMES.storagePrefix}${strandId}`);

    for (const name of dbNames) {
      try {
        LevelDB.destroyDB(name, true);
        logger.info(`Destroyed store: ${name}`);
      } catch (e) {
        logger.debug(`Destroy store skipped/failed for ${name}:`, e);
      }
    }
  } else {
    // Quereus-via-LevelDB: destroy every per-table store file.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LevelDB } = require('@optimystic/rn-leveldb');
    const DATABASE_NAME = 'quereus';
    const MAIN_TABLES = [
      'types', 'categories', 'items', 'item_quantifiers',
      'bundles', 'bundle_members',
      'log_entries', 'log_entry_items', 'log_entry_quantifier_values',
    ];

    const dbNames = [
      `${DATABASE_NAME}.__catalog__`.toLowerCase(),
      ...MAIN_TABLES.map(t => `${DATABASE_NAME}.main.${t}`.toLowerCase()),
    ];

    for (const name of dbNames) {
      try {
        LevelDB.destroyDB(name, true);
        logger.info(`Destroyed store: ${name}`);
      } catch (e) {
        logger.debug(`Destroy store skipped/failed for ${name}:`, e);
      }
    }
  }

  logger.info('Reset complete — restart the app to re-bootstrap.');
}
