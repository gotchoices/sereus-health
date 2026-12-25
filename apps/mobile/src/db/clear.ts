/**
 * Clearing the database.
 *
 * This used to wrap the core's clear to drain the save queue first, because the queue lived in this
 * app. It moved into the core (2026-12-25), and the core's `clearAllData` now drains it itself, so
 * every target clears the same way. Kept as a module so screens keep importing it from here.
 */
export { clearAllData } from '@serfab/health-core';
