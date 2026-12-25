/**
 * Saving and following saves: the write lane every write runs through, and the queue that runs a
 * log-entry change in the background and follows it until the cadre holds it. Shared by every target
 * (the phone, the web); each supplies only its device slots and its strand through the host.
 */
export * from './writeLane';
export * from './pendingChanges';
export * from './entryDraft';
export * from './historyOverlay';
