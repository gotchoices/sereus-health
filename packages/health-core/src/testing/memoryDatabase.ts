/**
 * An in-memory Quereus carrying health's canonical schema, for tests.
 *
 * **Node only, and deliberately not exported from the package index.** It reads the schema off disk
 * with `node:fs`, which no phone bundle may import — keeping it out of the barrel is what stops
 * Metro pulling it into the app. Import it by path from a test.
 *
 * What it is NOT: the strand. There is no Optimystic here, no cohort, no blobs — so this harness
 * can test what the SQL does and cannot test what replication does.
 *
 * `blobref` is Optimystic's type, registered by the Sereus plugin, so it does not exist here. The
 * schema is rewritten to Quereus's built-in `contentref`, which sereus's own schema guide names as
 * the substitute for exactly this case — "a blob reference column on a strand table too, with the
 * same handle and the same holds … when one schema must also run on a module that is not
 * Optimystic's". Both hand back the reference as a string, which is all the query layer reads.
 * Letting the type fall back to SQLite affinity instead returns `Uint8Array`, which is how this
 * difference announced itself.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '@quereus/quereus';
import { setStrandHost } from '../sereus/host';

/** The canonical schema every target shares (`design/specs/domain/schema.qsql`). */
export function canonicalSchemaSql(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return readFileSync(resolve(here, '../../../../design/specs/domain/schema.qsql'), 'utf8');
}

/**
 * Open a fresh database with the schema applied, and register it as the core's strand host so the
 * query modules run against it. Returns the handle for direct setup and assertions.
 *
 * The host supplies ONLY `database`: there is no strand here, so no blobs, no offline queue and no
 * durability. That is the point of those members being optional — a target without a strand is a
 * real target, not a broken one.
 */
export async function openMemoryDatabase(): Promise<Database> {
  const db = new Database();
  await db.exec("pragma default_vtab_module = 'memory'");
  await db.exec(canonicalSchemaSql().replace(/\bblobref\b/g, 'contentref'));
  await db.exec('apply schema main;');
  setStrandHost({ database: async () => db });
  return db;
}
