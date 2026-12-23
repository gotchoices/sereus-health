/**
 * Sereus Health's platform-agnostic core.
 *
 * Everything exported here runs anywhere JavaScript does: the phone app, a Node process, a browser.
 * Nothing in this package may import React, React Native or a DOM API — see README.
 */
export * from './util/index';
export * from './sync/writeLane';
export {
  setDatabaseProvider,
  clearDatabaseProvider,
  getDatabase,
  setLogActivityNotifier,
  noteLogActivity,
  type DatabaseProvider,
  type LogActivityNotifier,
} from './db/provider';
export * from './db/catalog';
export * from './db/logEntries';
export * from './db/documents';
export * from './db/stats';
