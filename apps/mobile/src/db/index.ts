/**
 * Quereus DB instance (singleton)
 *
 * Branches on USE_OPTIMYSTIC:
 *   true  → CadreService strand database (optimystic-backed, distributed-ready)
 *   false → standalone Database with rn-leveldb plugin (local-only, legacy)
 *
 * Both paths return a Quereus Database with the health schema already applied.
 * Higher-level code calls getDatabase() and doesn't know the backend.
 *
 * Backend-specific imports are lazy (require()) so each path only pulls in
 * its own dependencies.
 */
import type { Database } from '@quereus/quereus';
import { USE_OPTIMYSTIC, USE_QUEREUS } from './config';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createLogger, setStrandHost, type DurableSlot, type HealthSlot } from '@serfab/health-core';
import { createLiveModel, createMockModel, setHealthModel } from '@serfab/health-core/model';
import { getVariant } from '../mock/useVariant';
import { instrumentDatabase } from './perf';
import { noteLogActivity } from '../services/reminders/notifications';
import { ensureDatabaseInitialized } from './init';

const logger = createLogger('DB');

/**
 * This app, as the core's strand host.
 *
 * The core owns the queries, the documents and the change tracking; it does not own the node.
 * Everything a strand offers comes from `CadreService`, which already had every one of these
 * methods — this is one registration in place of the three informal seams that had grown up
 * separately (a database provider here, a direct `cadreService.blobs()` import in the document
 * layer, a structural `CadreLike` type in `pendingChanges`).
 *
 * The strand members are read through `cadreService` each time rather than bound once: the node is
 * rebuilt on a join and on a hibernation wake, and a bound handle would then be stale.
 *
 * Registered at module load, which is before any screen can call a query, because every data
 * module imports through here.
 */
setStrandHost({
  database: () => getDatabase(),
  ready: () => ensureDatabaseInitialized(),
  withBulkWrite: (fn) => cadreServiceLazy().withStrandOnline(fn),
  blobs: () => cadreServiceLazy().blobs(),
  offlineQueue: () => cadreServiceLazy().offlineQueue(),
  appSchemaState: () => cadreServiceLazy().appSchemaState(),
  commitDurability: (txId) => cadreServiceLazy().commitDurability(txId),
  onStrandReplaced: (handler) => cadreServiceLazy().onStrandReplaced(handler),
  onCommitHeld: (handler) => cadreServiceLazy().onCommitHeld(handler),
  onOfflineStatus: (handler) => cadreServiceLazy().onOfflineStatus(handler),
  noteLogActivity: () => { noteLogActivity().catch(() => {}); },
  // One AsyncStorage key per slot, as chat's host does. The key names are the ones the save queue
  // used when it lived in this app, so a save journaled by the previous build still replays.
  slot: (name) => asyncStorageSlot(SLOT_KEYS[name]),
  describeError: (error) => describeThrown(error),
});

/**
 * Which model this target reads: the database, or the design fixtures.
 *
 * Made ONCE, here, rather than branched on inside every data function — which is what
 * `if (!USE_QUEREUS)` used to be, 51 times over. The variant is passed as a function because a
 * deep link can change it while the app runs (`?variant=empty`).
 */
setHealthModel(USE_QUEREUS ? createLiveModel() : createMockModel(getVariant));

const SLOT_KEYS: Record<HealthSlot, string> = {
  pendingLogChanges: '@health/pendingLogChanges',
  queuedLogChanges: '@health/queuedLogChanges',
};

/** cadre-core's `DurableSlot` over one AsyncStorage key. A failed read rejects, as a slot must. */
function asyncStorageSlot(key: string): DurableSlot {
  return {
    async load() { return (await AsyncStorage.getItem(key)) ?? undefined; },
    async save(text: string) { await AsyncStorage.setItem(key, text); },
  };
}

/**
 * One sentence for a refused write. cadre-core's `describeThrown` also describes a thrown value that
 * is not an Error; required late, like `CadreService`, so the legacy path and unit tests do not load
 * the stack.
 */
function describeThrown(error: unknown): string {
  if (USE_OPTIMYSTIC) {
    try { return (require('@serfab/cadre-core') as { describeThrown(v: unknown): string }).describeThrown(error); } catch { /* below */ }
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * `CadreService`, required late.
 *
 * It boots a libp2p node at module scope, so importing it eagerly from here would start the node
 * for the legacy LevelDB path too — and for a unit test that wants neither. The host is registered
 * at load; nothing behind this function runs until something actually asks for a strand facility.
 */
function cadreServiceLazy(): typeof import('../services/CadreService').cadreService {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('../services/CadreService').cadreService;
}

let dbInstance: Database | null = null;
let dbInitPromise: Promise<Database> | null = null;
/** Set once the cadre service tells this module when the strand's database is replaced. */
let followingStrand = false;
/** Bumped each time the strand's database is replaced, so an open that raced a replacement retries. */
let strandGeneration = 0;

export async function getDatabase(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = USE_OPTIMYSTIC ? initOptimystic() : initLeveldb();

  try {
    return await dbInitPromise;
  } finally {
    dbInitPromise = null;
  }
}

// ---------------------------------------------------------------------------
// Optimystic backend
// ---------------------------------------------------------------------------

async function initOptimystic(): Promise<Database> {
  logger.info('Initializing database via CadreService (optimystic)...');

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { cadreService } = require('../services/CadreService');
  if (!followingStrand) {
    followingStrand = true;
    // A node rebuild (new relays, joining another cadre) or hibernation closes the strand's
    // database: the next getDatabase() re-attaches.
    cadreService.onStrandReplaced(() => {
      strandGeneration += 1;
      dbInstance = null;
      dbInitPromise = null;
    });
  }
  // The strand can be replaced while this open awaits (a join removing the old cadre right after):
  // keep a handle only if no replacement happened meanwhile, else open again.
  for (;;) {
    const generation = strandGeneration;
    await cadreService.ensureStarted();
    const db: Database = instrumentDatabase(cadreService.getHealthDatabase());
    await db.exec("PRAGMA schema_path = 'app,main'");
    if (generation !== strandGeneration) continue;
    dbInstance = db;
    logger.info('Database ready (optimystic strand)');
    return db;
  }
}

// ---------------------------------------------------------------------------
// LevelDB backend (legacy)
// ---------------------------------------------------------------------------

async function initLeveldb(): Promise<Database> {
  logger.info('Initializing database (leveldb)...');

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Database: DatabaseCtor, registerPlugin } = require('@quereus/quereus');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { plugin: leveldbPlugin } = require('@quereus/plugin-react-native-leveldb');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { LevelDB, LevelDBWriteBatch } = require('@optimystic/rn-leveldb');

  const db: Database = new DatabaseCtor();

  await registerPlugin(db, leveldbPlugin, {
    databaseName: 'quereus',
    moduleName: 'store',
    openFn: ((name: string, createIfMissing: boolean, errorIfExists: boolean) =>
      new LevelDB(name, createIfMissing, errorIfExists)) as unknown as any,
    WriteBatch: LevelDBWriteBatch as unknown as any,
  });

  // Check if schema already exists (persistent DB from prior run)
  let schemaExists = false;
  try {
    const row = await db.get(
      "SELECT name FROM schema() WHERE type = 'table' AND name = 'types'",
    );
    schemaExists = row !== undefined;
  } catch {
    schemaExists = false;
  }

  if (!schemaExists) {
    logger.info('First-time setup: applying schema (leveldb)...');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { applySchema } = require('./schema');
    await applySchema(db);
  }

  dbInstance = db;
  logger.info('Database ready (leveldb)');
  return db;
}

// ---------------------------------------------------------------------------
// Shutdown
// ---------------------------------------------------------------------------

export async function closeDatabase(): Promise<void> {
  if (USE_OPTIMYSTIC) {
    dbInstance = null;
    dbInitPromise = null;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { cadreService } = require('../services/CadreService');
    await cadreService.stop();
  } else {
    if (dbInstance) {
      await dbInstance.close();
    }
    dbInstance = null;
    dbInitPromise = null;
  }
}
