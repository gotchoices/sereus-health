/**
 * Backup and restore, from the core.
 *
 * This moved out whole as a core DOMAIN module rather than a model area: it is not "what a screen
 * reads", and a fixture-backed backup is not a thing anyone wants. Its two mock branches went with
 * it — an export that returned an empty backup and an import that refused — because in the core
 * the question does not arise.
 *
 * What it gains by being there: round-trip tests against a real database, which is what this
 * contract actually needs and what the app could never give it.
 */
export {
  exportBackup,
  importBackup,
  type BackupData,
  type ImportOptions,
  type ImportPreview,
  type ImportProgress,
} from '@serfab/health-core';
