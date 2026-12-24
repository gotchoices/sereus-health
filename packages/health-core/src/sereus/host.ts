/**
 * What a target supplies so the core can reach its strand.
 *
 * The core owns the queries, the documents and the change tracking; it does not own the node. On
 * the phone the host is `CadreService` over the kit's `createPhoneNode`; under Node it is a real
 * `CadreNode` over the file store; in a test it is an in-memory Quereus and nothing else. Chat's
 * `NodeHost` is the same idea one level up — the app builds the node, the core never constructs
 * one.
 *
 * **One port, decided once.** Before this there were three informal versions of it, each invented
 * under local pressure: a `setDatabaseProvider` in `db/index.ts`, a direct `cadreService.blobs()`
 * import in the document layer, and a structural `CadreLike` type in `pendingChanges.ts` with a
 * lazy `require` behind it. Every new need was about to add a fourth. A host interface the app
 * implements costs one decision instead of one per accessor.
 *
 * **Only `database` is required.** Everything else is what a *strand* offers — durability, the
 * offline queue, large values — and a target that has no strand (a unit test over an in-memory
 * database) supplies none of it. The core must therefore treat every optional member as absent,
 * not as broken: on health that is the ordinary solo case, not a failure.
 */
import type { Database } from '@quereus/quereus';
import type {
  StrandBlobs,
  StrandCommitDurability,
  StrandOfflineQueue,
  StrandOfflineStatus,
} from '@serfab/cadre-core';

export interface StrandHost {
  /** The database to run against. May be called many times; may return a new handle after a rebuild. */
  database(): Promise<Database>;

  /**
   * Make the database usable before the first query: open it, apply the schema, seed it.
   *
   * The target owns this because only it knows what opening means — founding a strand on a phone,
   * opening a file store under Node, nothing at all for an in-memory test whose database was ready
   * before it was handed over. Awaited by every model read, and expected to be cheap after the
   * first call.
   */
  ready?(): Promise<void>;

  /**
   * Run a bulk write — a catalog import, a backup restore — the way this target wants bulk writes
   * run.
   *
   * On the phone that means putting the strand in online mode for the duration: offline mode
   * queues every transaction and sends them one at a time, costing several times an online commit
   * each and leaving later saves waiting behind the import. A target with no strand runs the work
   * unchanged, which is why the default is to just call it.
   */
  withBulkWrite?<T>(fn: () => Promise<T>): Promise<T>;

  /**
   * This strand's large values — what a `blobref` column references. Undefined before the strand
   * opens and while it hibernates, so a caller checks rather than holding one.
   */
  blobs?(): StrandBlobs | undefined;

  /** The strand's offline queue: entries, per-transaction status, outcomes. */
  offlineQueue?(): StrandOfflineQueue | undefined;

  /**
   * What is known about one commit by its `StampId()`: whether another machine holds it, and
   * whether anything will report it later. Undefined when the commit is unknown.
   *
   * On a party of one this is `heldElsewhere: false` for ever, and that is correct rather than
   * pending — health is designed to run with no other machine. A UI reads it to *show* where a
   * change got to, never to decide whether the change counts.
   */
  commitDurability?(txId: string): StrandCommitDurability | undefined;

  /** Told that the strand's database was replaced (node rebuilt, hibernation): held handles are closed. */
  onStrandReplaced?(handler: () => void): () => void;

  /** Told that a commit is now held by another machine. */
  onCommitHeld?(handler: (txId: string) => void): () => void;

  /** Every status the offline queue reports for every transaction. */
  onOfflineStatus?(handler: (e: StrandOfflineStatus) => void): () => void;

  /**
   * Told that a log entry was written. The phone resets its inactivity nudge on this; a test or a
   * CLI has nothing to do with it, which is why the core does not import the notification module.
   */
  noteLogActivity?(): void;
}

let host: StrandHost | null = null;

/** Register this target's strand host. Called once at start-up, before any query runs. */
export function setStrandHost(next: StrandHost): void {
  host = next;
}

/** Forget the registered host — for a test that wants a clean slate between cases. */
export function clearStrandHost(): void {
  host = null;
}

/**
 * The registered host, or null.
 *
 * Null is a real answer, not an error: a target may run the core with no strand at all. Callers
 * that merely *want* a strand facility (durability, blobs) check for null; `getDatabase` is the
 * one place that insists, because a query with nowhere to run is a wiring mistake.
 */
export function strandHost(): StrandHost | null {
  return host;
}

/**
 * The database to run against.
 *
 * Throws rather than returning null: a query reaching here with nothing registered is a start-up
 * mistake, and a null would surface as an unrelated error several frames away.
 */
export async function getDatabase(): Promise<Database> {
  if (!host) {
    throw new Error(
      'No strand host registered. The target must call setStrandHost() from @serfab/health-core '
      + 'before any query runs.',
    );
  }
  return host.database();
}

/** Run `fn` as a bulk write, if the target treats those specially; otherwise just run it. */
export async function withBulkWrite<T>(fn: () => Promise<T>): Promise<T> {
  return host?.withBulkWrite ? host.withBulkWrite(fn) : fn();
}

/** Make the database usable, if the target has anything to do. Safe to call on every read. */
export async function ready(): Promise<void> {
  await host?.ready?.();
}

/** This strand's large values, or undefined when there is no strand or it is not open. */
export function strandBlobs(): StrandBlobs | undefined {
  return host?.blobs?.();
}

/** Fire the host's log-activity hook, never throwing and never blocking the caller. */
export function noteLogActivity(): void {
  if (!host?.noteLogActivity) return;
  try {
    host.noteLogActivity();
  } catch {
    /* a reminder that could not be rescheduled must never fail the write that triggered it */
  }
}
