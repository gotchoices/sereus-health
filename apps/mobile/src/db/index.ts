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
import { USE_OPTIMYSTIC } from './config';
import { createLogger, setDatabaseProvider, setLogActivityNotifier } from '@serfab/health-core';
import { instrumentDatabase } from './perf';
import { noteLogActivity } from '../services/reminders/notifications';

const logger = createLogger('DB');

/**
 * Tell the core how this app opens its database, and what to do when a log entry lands.
 *
 * The core runs every query but knows nothing about where the database came from — on the phone
 * that is the strand through `CadreService`, or a standalone Quereus on the legacy path. Registered
 * at module load, which is before any screen can call a query, because every data module imports
 * through here.
 */
setDatabaseProvider(() => getDatabase());
setLogActivityNotifier(() => { noteLogActivity().catch(() => {}); });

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
  const { LevelDB, LevelDBWriteBatch } = require('rn-leveldb');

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
