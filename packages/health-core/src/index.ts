/**
 * Sereus Health's platform-agnostic core: the query layer and the strand seam.
 *
 * The app MODEL — what screens read, with its mock and live implementations — is a level above
 * this and lives at `@serfab/health-core/model`. They are deliberately separate barrels: the two
 * levels have types of the same name (a database row and the shape a screen renders are both a
 * "LogEntry") and conflating them is how one silently becomes the other.
 *
 * Everything exported here runs anywhere JavaScript does: the phone app, a Node process, a browser.
 * Nothing in this package may import React, React Native or a DOM API — see README.
 */
export * from './util/index';
export * from './sync/index';
export {
  setStrandHost,
  clearStrandHost,
  strandHost,
  getDatabase,
  strandBlobs,
  noteLogActivity,
  ready,
  withBulkWrite,
  newSchemaState,
  DocumentsUnavailableError,
  deviceSlot,
  clearMemorySlots,
  describeError,
  type StrandHost,
  type HealthSlot,
  type DurableSlot,
} from './sereus/host';
export * from './sereus/sapp';
export * from './db/catalog';
export * from './db/logEntries';
export * from './db/documents';
export * from './db/stats';
export * from './db/clear';
export * from './db/queries';
export * from './db/graphSeries';
export * from './backup/index';
