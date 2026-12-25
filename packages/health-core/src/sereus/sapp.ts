/**
 * The health sApp: what every machine of a record must agree on to run the same strand.
 *
 * These lived in the phone's `CadreService` while the phone was the only machine. With a browser
 * founding and joining records too, they are a contract between targets: a machine that declared a
 * different sApp id would not be admitted to the strand, and one that declared an older schema
 * version would be refused (a strand refuses an app whose version is below the highest it has seen).
 * So there is one copy, here, and each target supplies only the schema text, which it bundles its own
 * way (Metro's transformer on the phone, Vite's `?raw` in a browser).
 */

/** The sApp id the strand is filed under; a node's strand filter admits only this. */
export const HEALTH_SAPP_ID = 'org.sereus.health';

/** The sApp's version string (not the schema's). */
export const HEALTH_SAPP_VERSION = '1.1';

/**
 * The App schema's version (`SAppConfig.schemaVersion`): raise it with every change to
 * design/specs/domain/schema.qsql. A strand refuses an app whose number is lower than the newest any
 * member has applied, so an older app cannot undo a newer one's columns.
 */
export const HEALTH_SCHEMA_VERSION = 2;

/**
 * The inner DDL of schema.qsql. The file wraps everything in `declare schema main { ... }`, and
 * cadre-core's StrandDatabase wraps what it is given in `declare schema App { ... }; apply schema
 * App;`, so the outer wrapper is stripped for it to re-wrap.
 */
export function extractInnerDDL(schemaSql: string): string {
  return schemaSql
    .replace(/^\s*--[^\n]*\n/gm, '') // comment lines
    .replace(/^declare\s+schema\s+\w+\s*\{/m, '') // the opening
    .replace(/\}\s*$/, '') // the closing brace
    .trim();
}

/** The `sAppConfig` a target passes to `foundStrand`, from the schema text it bundled. */
export function healthSAppConfig(schemaSql: string) {
  return {
    id: HEALTH_SAPP_ID,
    version: HEALTH_SAPP_VERSION,
    schemaVersion: HEALTH_SCHEMA_VERSION,
    schema: extractInnerDDL(schemaSql),
    // Unsigned: accepted only because each target's node sets `requireSignedSchemas: false`.
    // MIGRATION TODO: sign the schema, then drop that on every target together.
    signature: '',
  };
}

/** The health strand's id, as an app record in the edge node's node-local store, per party (dot-free key). */
export function healthStrandKey(partyId: string): string {
  return `health-strand-${partyId}`;
}

/** The part of cadre-core's `NodeLocalKv` the strand-id record needs. */
export interface StrandIdRecords {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  flush(): Promise<void>;
}

/**
 * The health strand's id for a party, minted on first use. In a cadre this machine joined, the strand
 * it moved from the cadre it left (`formerPartyId`) keeps its id, so the record follows it. Flushed
 * before returning, so the id is on disk before a strand is founded under it.
 */
export async function healthStrandId(
  records: StrandIdRecords,
  partyId: string,
  mint: () => string,
  formerPartyId?: string,
): Promise<string> {
  const key = healthStrandKey(partyId);
  const existing = await records.get(key);
  if (existing) return existing;
  const moved = formerPartyId ? await records.get(healthStrandKey(formerPartyId)) : undefined;
  const id = moved ?? mint();
  await records.set(key, id);
  await records.flush();
  return id;
}
