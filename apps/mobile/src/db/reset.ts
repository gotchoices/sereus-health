import AsyncStorage from '@react-native-async-storage/async-storage';

import { createLogger } from '../util/logger';
import { USE_OPTIMYSTIC } from './config';
import { closeDatabase } from './index';
import { resetInitializationState } from './init';
import { controlStorageScope } from '@serfab/cadre-core';
import {
  OPTIMYSTIC_DB_PREFIX,
  NODE_LOCAL_STRAND_ID,
  IDENTITY_DB_ID,
} from '../services/CadreService';

/** Set once a catalog has been seen, so later launches skip the onboarding gate (App.tsx). */
export const CATALOG_SET_UP_KEY = '@health/catalogSetUp';

const logger = createLogger('DB Reset');

/**
 * Dev-only: reset the database.
 *
 * Optimystic mode: stops CadreService (which closes its LevelDB handles),
 *                  clears persisted identifiers, then destroys the
 *                  per-strand `optimystic-<strandId>` LevelDB directories
 *                  (including `optimystic-control` for the node identity
 *                  + control-network state).
 * Quereus-LevelDB mode: closes DB, destroys per-table LevelDB store files.
 *
 * On next launch the app re-bootstraps with empty data and a fresh
 * libp2p peer ID.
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
    // Read identifiers before clearing so we know which LevelDB directories
    // to nuke.
    const strandId = await AsyncStorage.getItem('@sereus/healthStrandId');
    const partyId = await AsyncStorage.getItem('@sereus/partyId');
    await AsyncStorage.multiRemove([
      '@sereus/partyId',
      '@sereus/healthStrandId',
      '@sereus/healthStrandFounded',
      '@sereus/healthStrandType', // STRAND_TYPE_KEY (services/CadreService.ts)
      '@sereus/bootstrapNodes',
      '@sereus/connectionsSnapshot', // CONNECTIONS_SNAPSHOT_KEY (data/sereusConnections.ts)
    ]);

    // Destroy the optimystic LevelDB directories: the identity store, the
    // node-local records, the control network's store (cadre-core 1.8+ names it
    // by scope key, `control-<party id hex>`), and the strand store.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LevelDB } = require('rn-leveldb');
    const dbNames = [
      `${OPTIMYSTIC_DB_PREFIX}${IDENTITY_DB_ID}`,
      `${OPTIMYSTIC_DB_PREFIX}${NODE_LOCAL_STRAND_ID}`,
    ];
    if (partyId) dbNames.push(`${OPTIMYSTIC_DB_PREFIX}${controlStorageScope(partyId)}`);
    if (strandId) dbNames.push(`${OPTIMYSTIC_DB_PREFIX}${strandId}`);

    for (const name of dbNames) {
      try {
        LevelDB.destroyDB(name, true);
        logger.info(`Destroyed optimystic store: ${name}`);
      } catch (e) {
        logger.debug(`Destroy optimystic store skipped/failed for ${name}:`, e);
      }
    }
  } else {
    // Quereus-via-LevelDB: destroy every per-table store file.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LevelDB } = require('rn-leveldb');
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
