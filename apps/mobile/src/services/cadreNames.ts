/**
 * The names health's cadre data is stored under.  Each is a persistence contract: renaming one
 * orphans every installed phone's records, so they are pinned in test/unit/cadreNames.test.ts.
 */

/** The kit's storage names for health's phone node (`createPhoneNode({ names })`). */
export const PHONE_NODE_NAMES = {
  storagePrefix: 'health-',
  nodeLocalDb: 'health-node-local',
  nodeLocalKvPrefix: 'health:node-local:',
} as const;

/** The health strand's id, an app record in the kit's node-local store, per party (dot-free key). */
export function healthStrandKey(partyId: string): string {
  return `health-strand-${partyId}`;
}

/**
 * Where builds before the phone node (2026-12) kept the party id.  Its presence with no saved start
 * marks an install whose cadre this build cannot open.
 */
export const LEGACY_PARTY_ID_KEY = '@sereus/partyId';
