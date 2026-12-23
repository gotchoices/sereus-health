/**
 * How the core reaches a database, and the one thing it tells the platform back.
 *
 * The core runs the queries; it does not know where the database came from. On the phone that is
 * the strand's database through `CadreService` (or, on the legacy path, a standalone Quereus with
 * the rn-leveldb plugin); under Node it is whatever a test or a CLI opened. Each target registers
 * its own provider at start-up and the core asks for one when it needs it.
 *
 * Deliberately a registered provider rather than a parameter on every call: every query module
 * would otherwise thread a handle through its whole surface, and the app's own code calls those
 * modules from dozens of places.
 */
import type { Database } from '@quereus/quereus';

/** Resolves the database to run against. May be called many times; may return a new handle. */
export type DatabaseProvider = () => Promise<Database>;

let provider: DatabaseProvider | null = null;

/** Register how this target opens its database. Called once, before any query runs. */
export function setDatabaseProvider(next: DatabaseProvider): void {
  provider = next;
}

/** Forget the registered provider — for a test that wants a clean slate between cases. */
export function clearDatabaseProvider(): void {
  provider = null;
}

/**
 * The database to run against.
 *
 * Throws rather than returning null: a query reaching here with nothing registered is a wiring
 * mistake at start-up, and a null would surface as an unrelated error several frames away.
 */
export async function getDatabase(): Promise<Database> {
  if (!provider) {
    throw new Error(
      'No database provider registered. The app must call setDatabaseProvider() from '
      + '@serfab/health-core before any query runs.',
    );
  }
  return provider();
}

/**
 * Told that a log entry was written.
 *
 * The phone resets its inactivity nudge on this; a CLI or a test has nothing to do with it, which
 * is exactly why the core does not import the notification module. Failures are swallowed: a
 * reminder that could not be rescheduled must never fail the write that triggered it.
 */
export type LogActivityNotifier = () => void | Promise<void>;

let logActivityNotifier: LogActivityNotifier | null = null;

/** Register what to do when a log entry is written. Optional; nothing happens without one. */
export function setLogActivityNotifier(next: LogActivityNotifier | null): void {
  logActivityNotifier = next;
}

/** Fire the notifier, never throwing and never blocking the caller. */
export function noteLogActivity(): void {
  if (!logActivityNotifier) return;
  try {
    Promise.resolve(logActivityNotifier()).catch(() => {});
  } catch {
    /* a notifier that throws synchronously must not fail the write either */
  }
}
