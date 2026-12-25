/**
 * CadreService — the app's one cadre node, built by the Sereus kit.
 *
 * The node is `@serfab/cadre-rn`'s phone node (`createPhoneNode`): identity and owner key in the
 * platform secure store (`keychainSecureStore`), durable party-scoped node-local records, a LevelDB
 * database per storage scope, owner genesis, and the last start (party id, relays, offline mode)
 * remembered for the next launch. The health strand is founded with `foundStrand`, closed, and its
 * row in the control database carries its member key; every launch calls `foundStrand` again,
 * which adopts the published row.
 *
 * This file keeps the interface the data layer has always called (`ensureStarted`,
 * `getHealthDatabase`, the offline queue and durability), as ser/chat did when it adopted the kit.
 * The cadre screen works through `@serfab/cadre-client` over the same node (src/cadre/client.ts).
 *
 * References (gotchoices/sereus):
 *   packages/cadre-rn/README.md ("Phone node")
 *   packages/reference-app-rn/src/cadre-phone.ts, chat-strand.ts (the kit's worked example)
 *   ser/chat apps/mobile/src/host/CadreService.ts
 */

import {
  decodeCadreInvitation,
  decodeOwnerGrant,
  generateStrandMemberKey,
  OWNER_GRANT_PREFIX,
  resolveStunServers,
  type CadreNode,
  type CadreNodeEvents,
  type ControlDatabase,
  type StrandBlobs,
  type StrandCommitDurability,
  type StrandCommitHeld,
  type StrandInstance,
  type StrandAppSchemaDeferred,
  type StrandAppSchemaState,
  type StrandOfflineQueue,
  type StrandOfflineStatus,
  type StrandQueueState,
} from '@serfab/cadre-core';
import {
  createPhoneNode,
  webrtcListenAddrs,
  type JoinCadreResult,
  type JoinCredential,
  type PendingStrandMove,
  type PhoneJoinProgress,
  type PhoneNodeOptions,
  type PhoneNodeStatus,
} from '@serfab/cadre-rn/phone-node';
import { buildNoiseCrypto, DEFAULT_NOISE_CRYPTO_MODE } from '@serfab/cadre-rn/noise-crypto';
import { phoneNodeLifecycle } from '@serfab/cadre-rn/lifecycle';
import { createBackgroundRunner, type RunnerState } from '@serfab/cadre-client/lifecycle';
import { writable, type Readable } from '@serfab/cadre-client';
import { AppState } from 'react-native';
import { CONTROL_OP_TIMEOUT_MS, withTimeout } from './cadreAsync';
import { webSockets } from '@libp2p/websockets';
import { circuitRelayTransport } from '@libp2p/circuit-relay-v2';
import { webRTC } from '@libp2p/webrtc';
import { LevelDB, LevelDBWriteBatch } from '@optimystic/rn-leveldb';
import type { Database } from '@quereus/quereus';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SCHEMA_SQL from '../../../../design/specs/domain/schema.qsql';
import { keychainSecureStore } from './keychainSecureStore';
import { healthStrandKey, LEGACY_PARTY_ID_KEY, PHONE_NODE_NAMES } from './cadreNames';
import { createLogger } from '@serfab/health-core';

const logger = createLogger('CadreService');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SAPP_ID = 'org.sereus.health';
const SAPP_VERSION = '1.1';
/**
 * The health App schema's version (sereus 1.24 `SAppConfig.schemaVersion`): raise it with every
 * change to design/specs/domain/schema.qsql.  A strand refuses an app whose number is lower than
 * the newest any member has applied, so an older app cannot undo a newer one's columns.
 */
const SAPP_SCHEMA_VERSION = 2;
/**
 * The format of what this build keeps on the device, saved with each start (`dataVersion`) and read
 * back as `SavedStart.writtenBy`.  Raise it when stored data stops being readable by older builds.
 */
const DATA_VERSION = '1';

/** How long a read or save waits for a started hibernation to reach the health strand before waking it. */
const HIBERNATION_SETTLE_MS = 5000;

/** Guest invitation validity window (24h) — long enough for a doctor visit. */
const INVITE_EXPIRY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Health schema
// ---------------------------------------------------------------------------

/**
 * Extract the inner DDL from schema.qsql.
 * schema.qsql wraps everything in `declare schema main { ... }`.
 * StrandDatabase wraps it in `declare schema App { ... }; apply schema App;`.
 * We strip the outer wrapper so StrandDatabase can re-wrap.
 */
function extractInnerDDL(schemaSql: string): string {
  return schemaSql
    .replace(/^\s*--[^\n]*\n/gm, '')        // strip comment lines
    .replace(/^declare\s+schema\s+\w+\s*\{/m, '') // strip opening
    .replace(/\}\s*$/, '')                    // strip closing brace
    .trim();
}

const HEALTH_SAPP_CONFIG = {
  id: SAPP_ID,
  version: SAPP_VERSION,
  schemaVersion: SAPP_SCHEMA_VERSION,
  schema: extractInnerDDL(SCHEMA_SQL),
  // Unsigned — accepted only because `requireSignedSchemas: false` below.
  signature: '',
};

// ---------------------------------------------------------------------------
// The phone node
// ---------------------------------------------------------------------------

/**
 * The phone node, created once at module scope (the kit refuses a second over the same storage).
 * Event handlers go through `phone.on`, which re-applies them to every node a start builds.
 */
const phone = createPhoneNode({
  secureStore: keychainSecureStore,
  leveldb: {
    openFn: (name, createIfMissing, errorIfExists) => new LevelDB(name, createIfMissing, errorIfExists),
    WriteBatch: LevelDBWriteBatch,
    // Deletes a closed database: the kit uses it to remove a cadre's data from the phone
    // (removed from the cadre, or a cadre left behind on joining another).
    destroy: (name: string) => LevelDB.destroyDB(name),
  },
  // WebSockets and circuit relay (the kit's defaults) plus WebRTC: with a relay reserved the phone
  // also offers a `/webrtc` address, so another machine can upgrade a relayed connection to a
  // direct one.  Each Sereus relay is also a STUN server.  As the reference app.
  transports: (relayAddrs) => [
    webSockets(),
    circuitRelayTransport(),
    webRTC({ rtcConfiguration: { iceServers: resolveStunServers([...relayAddrs]) } }),
  ] as never, // the transports' component types differ in detail between libp2p packages; libp2p accepts them
  listenAddrs: webrtcListenAddrs,
  // Native SHA-256 / ChaCha20-Poly1305 for libp2p-noise: its pure-JS browser build is slow enough on
  // Hermes to miss libp2p's own pings and drop connections (sereus#13).
  noiseCrypto: { build: buildNoiseCrypto, defaultMode: DEFAULT_NOISE_CRYPTO_MODE },
  names: PHONE_NODE_NAMES,
  dataVersion: DATA_VERSION,
  configure: (config) => ({
    ...config,
    // Only health strands.  The kit admits every strand the control network lists.
    strandFilter: { mode: 'sAppId', sAppId: SAPP_ID },
    // The health sApp config is unsigned (its `id` is a name, not an author key), so fail-closed
    // checking would refuse the strand.  MIGRATION TODO: sign the schema, then drop this.
    requireSignedSchemas: false,
  }),
});

/** The lifecycle runner's state, for the sync status UI. */
export type CadreLifecycle = { state: RunnerState; resuming: boolean; degraded: boolean };

/**
 * The kit's lifecycle runner: on `background` it hibernates the node's strands and keeps the control
 * connection for as long as the OS allows; on `active` it starts the node again if the OS killed it
 * (from the saved start) and waits, bounded, for the control network to reconnect.  Started once,
 * after the first successful start.  A node it starts again is a new node: the status watcher in
 * `CadreServiceImpl` re-attaches the health strand on it.
 */
const runner = createBackgroundRunner({ ...phoneNodeLifecycle(phone), appState: AppState });
const lifecycleStore = writable<CadreLifecycle>({ state: 'foreground', resuming: false, degraded: false });
/** The phone node's status, for screens (`removed`, mostly). */
const statusStore = writable<PhoneNodeStatus>(phone.status);
phone.onStatus((status) => statusStore.set(status));
runner.onStateChange((state) => {
  lifecycleStore.set({ state, resuming: runner.resuming, degraded: runner.degraded });
  if (state === 'background-connected') cadreService.beginHibernation();
  logger.info(`lifecycle: ${state}${runner.resuming ? ' (resuming)' : ''}${runner.degraded ? ' (degraded)' : ''}`);
  // Back in front: wake the health strand now, so queued saves go out and screens read at once.
  if (state === 'foreground' && !runner.resuming) {
    cadreService.ensureStarted().catch((err) => logger.warn('waking the health strand failed:', err));
  }
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type EventHandler<T> = (payload: T) => void;

/**
 * An install made before the phone node, whose cadre this build cannot open.  Its message is for the
 * person (screens show it in place of their generic load error).
 */
export class LegacyInstallError extends Error {
  constructor() {
    super(
      'This install holds a cadre from an earlier build, which this version cannot open.  Export a ' +
        'backup from an earlier build if you need your data, then clear the app data to start over.',
    );
    this.name = 'LegacyInstallError';
  }
}

/**
 * An owner removed this device from its cadre: the kit stopped the node and deleted the cadre's data
 * here.  Nothing starts again until the person chooses to (`restartAfterRemoval`).
 */
export class RemovedFromCadreError extends Error {
  constructor() {
    super('This device was removed from its cadre.');
    this.name = 'RemovedFromCadreError';
  }
}

/** The health strand is still moving into the cadre this device joined; it opens once the move finishes. */
export class StrandStillMovingError extends Error {
  constructor() {
    super('Your health data is still moving into the cadre this device joined.');
    this.name = 'StrandStillMovingError';
  }
}

/** Pasted text as the credential it is: an owner grant by its prefix, else a machine invitation. */
export function decodeJoinCredential(text: string): JoinCredential {
  const trimmed = text.trim();
  return trimmed.startsWith(OWNER_GRANT_PREFIX) ? decodeOwnerGrant(trimmed) : decodeCadreInvitation(trimmed);
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

class CadreServiceImpl {
  private healthStrand: StrandInstance | null = null;
  /** The node the health strand was attached on; a different running node means a rebuild. */
  private strandNode: CadreNode | null = null;
  /** The strand was closed by a rebuild: attach it again once the new node runs. */
  private reattachPending = false;
  /** The health strand is hibernating on the running node (the lifecycle runner, in the background). */
  private hibernated = false;
  /** Settles once a hibernation the runner started has reached the health strand (or after a bound). */
  private hibernationSettled: Promise<void> | null = null;
  private settleHibernation: (() => void) | null = null;
  /**
   * A join or a dissolve is switching the node between cadres: the status watcher must not re-attach
   * the strand meanwhile (the strand may still be moving); the switch attaches it when it ends.
   */
  private switching = false;
  /** The person chose to start again after a removal (see `restartAfterRemoval`). */
  private restartAllowed = false;
  private _strandId: string | null = null;
  private _startError: string | null = null;
  private _startPromise: Promise<void> | null = null;
  /** Listeners for "a health-strand commit is now held by the rest of its cohort" (see onCommitHeld). */
  private readonly commitHeldHandlers = new Set<(transactionId: string) => void>();
  /** Listeners for the health strand's offline queue (see onOfflineStatus / onQueueState). */
  private readonly offlineStatusHandlers = new Set<(e: StrandOfflineStatus) => void>();
  private readonly queueStateHandlers = new Set<(e: StrandQueueState) => void>();
  /** Told when the health strand's database was replaced (see `onStrandReplaced`). */
  private readonly strandReplacedHandlers = new Set<() => void>();

  constructor() {
    // A rebuild (new relays, `phone.restart`) or a stop closes the node the health strand runs on,
    // and with it the strand's database.  Re-attach on the new node, and tell whoever holds the
    // old database handle (src/db/index.ts).
    phone.onStatus((status) => {
      const node = status.state === 'running' ? status.node : null;
      if (this.strandNode && node !== this.strandNode) {
        logger.info(`Node ${node ? 'rebuilt' : status.state}: health strand closed`);
        this.healthStrand = null;
        this.strandNode = null;
        this._startPromise = null;
        this.hibernated = false;
        // A rebuild passes through `stopped` before the new node runs; `stop()` clears
        // `strandNode` first, so a stop the app asked for never lands here.
        this.reattachPending = true;
        for (const h of this.strandReplacedHandlers) {
          try { h(); } catch (err) { logger.warn('strand-replaced handler failed:', err); }
        }
      }
      if (node && this.reattachPending && !this.switching) {
        this.reattachPending = false;
        logger.info('Re-attaching the health strand on the rebuilt node');
        this.ensureStarted().catch((err) => logger.warn('re-attaching the health strand failed:', err));
      }
    });
    // The lifecycle runner hibernates the strand in the background, which closes its database on
    // the same node.  The next `ensureStarted` (a read, a save, or the return to the foreground)
    // wakes it; until then nobody may hold the old handle.
    phone.on('strand:hibernating', (e: { strandId: string }) => {
      if (e.strandId !== this._strandId) return;
      logger.info('Health strand hibernating');
      this.dropForHibernation();
      this.settleHibernation?.();
    });

    // Forwarded for the health strand only, to whoever tracks sync status (`@serfab/health-core` sync/pendingChanges).
    // `phone.on` re-applies each handler to every node a start builds.
    phone.on('strand:offline-status', (e: StrandOfflineStatus) => {
      if (e.strandId !== this._strandId) return;
      for (const h of this.offlineStatusHandlers) {
        try { h(e); } catch (err) { logger.warn('offline-status handler failed:', err); }
      }
    });
    phone.on('strand:queue-state', (e: StrandQueueState) => {
      if (e.strandId !== this._strandId) return;
      logger.debug('queue state:', JSON.stringify(e.state));
      for (const h of this.queueStateHandlers) {
        try { h(e); } catch (err) { logger.warn('queue-state handler failed:', err); }
      }
    });
    phone.on('strand:commit-held', (e: StrandCommitHeld) => {
      if (e.strandId !== this._strandId) return;
      for (const h of this.commitHeldHandlers) {
        try { h(e.transactionId); } catch (err) { logger.warn('commit-held handler failed:', err); }
      }
    });

    // An App schema upgrade that did not land at connect says here WHY it is waiting, which is the
    // one fact that distinguishes a refusal that passes by itself (`queue` -- it clears when the
    // offline queue drains) from one that needs another machine (`cohort`). Nothing recorded it
    // before, so an upgrade that silently stayed on the old schema left only its symptom behind:
    // a `RelationNotFoundError` for whatever table the new version added.
    phone.on('strand:app-schema-deferred', (e: StrandAppSchemaDeferred) => {
      if (e.strandId !== this._strandId) return;
      logger.warn(
        `App schema apply DEFERRED, waiting for ${e.waitingFor}`
        + (e.transactionIds.length ? ` (${e.transactionIds.length} queued tx)` : ''),
      );
    });
    phone.on('strand:app-schema-applied', (e: { strandId: string }) => {
      if (e.strandId !== this._strandId) return;
      logger.info('App schema apply LANDED');
    });
  }

  /** The lifecycle runner's state: background / resuming / degraded (a resume that timed out). */
  get lifecycle(): Readable<CadreLifecycle> {
    return lifecycleStore;
  }

  /** The phone node's status: `removed` after an owner removed this device from its cadre. */
  get status(): Readable<PhoneNodeStatus> {
    return statusStore;
  }

  /**
   * After a removal: start again — the cadre this app founded and left, when the kit kept it
   * (`formerPartyId`), else a new cadre of its own.
   */
  async restartAfterRemoval(): Promise<void> {
    this.restartAllowed = true;
    try {
      await this.ensureStarted();
    } finally {
      this.restartAllowed = false;
    }
  }

  /**
   * Join another cadre (an app's, or the person's main one) with an owner grant or a machine
   * invitation (`decodeJoinCredential`): the kit stops this node, joins, and moves health's strand
   * along (an owner grant is needed for that).  On success the health strand is attached in the
   * joined cadre, unless its move has not finished (`StrandStillMovingError` from `ensureStarted`
   * until `finishStrandMove` completes it).  On failure the kit has put this app back where it was.
   */
  async joinCadre(
    credential: JoinCredential,
    options: { signal?: AbortSignal; onProgress?: (progress: PhoneJoinProgress) => void } = {},
  ): Promise<JoinCadreResult> {
    return this.switchCadre(() => phone.joinCadre(credential, options));
  }

  /** The strands a join left waiting to move, or undefined. */
  pendingStrandMove(): Promise<PendingStrandMove | undefined> {
    return phone.pendingStrandMove();
  }

  /** Move the strands a join left waiting (on the running node), then attach the health strand. */
  async finishStrandMove(): Promise<void> {
    await phone.finishStrandMove();
    await this.ensureStarted();
  }

  /**
   * Delete the cadre this app founded and left by joining another (`dissolveFormerParty`); `discard`
   * gives up strands and joins only the old cadre holds.  The kit stops and restarts the node.
   */
  async dissolveFormerParty(discard?: string[]): Promise<void> {
    await this.switchCadre(() => phone.dissolveFormerParty(discard ? { discard } : undefined));
  }

  /** Run a kit call that switches the node between cadres, then attach the health strand where it runs now. */
  private async switchCadre<T>(fn: () => Promise<T>): Promise<T> {
    this.switching = true;
    let outcome: { ok: true; value: T } | { ok: false; error: unknown };
    try {
      outcome = { ok: true, value: await fn() };
    } catch (error) {
      outcome = { ok: false, error }; // the kit has put this app back in the cadre it ran before
    } finally {
      this.switching = false;
      this.reattachPending = false;
    }
    if (phone.status.state === 'running') {
      try {
        await this.ensureStarted();
      } catch (err) {
        // A move still running is not a failed switch: the screen shows it as a step.
        if (!(err instanceof StrandStillMovingError)) logger.warn('attaching the health strand after the switch failed:', err);
      }
    }
    if (!outcome.ok) throw outcome.error;
    return outcome.value;
  }

  /** The kit's phone node (for `@serfab/cadre-client`). */
  get phoneNode() {
    return phone;
  }

  /** Whether the node is running. */
  get isRunning(): boolean {
    return phone.status.state === 'running';
  }

  /** Party ID for this network (null before start). */
  get partyId(): string | null {
    return phone.options?.partyId ?? null;
  }

  /** Peer ID of this node (undefined before start). */
  get peerId(): string | undefined {
    return phone.node?.peerId?.toString();
  }

  /** Last startup error, if any. */
  get startError(): string | null {
    return this._startError;
  }

  /** The owner public key (base64url) this phone signs with, or null when it holds none. */
  getOwnerPublicKey(): string | null {
    return phone.ownerPublicKey();
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  /**
   * Ensure the node is started and the health strand is ready.
   * Idempotent — concurrent callers share the same promise.
   */
  async ensureStarted(): Promise<void> {
    if (this.healthStrand) return;
    // Removed: never found a new cadre (or restart the old one) behind the person's back.
    if (phone.status.state === 'removed' && !this.restartAllowed) throw new RemovedFromCadreError();
    if (this._startPromise) return this._startPromise;
    this._startPromise = this.hibernated && phone.node === this.strandNode ? this.wake() : this.doStart();
    try {
      await this._startPromise;
    } catch (err) {
      this._startPromise = null;
      throw err;
    }
  }

  /**
   * The lifecycle runner is taking the app to the background, where it hibernates the strands.  The
   * strand's database closes during that quiesce, before `strand:hibernating` says so, so the handle
   * is dropped now: a read or save meanwhile waits for the hibernation, then wakes the strand.
   */
  beginHibernation(): void {
    if (!this.healthStrand) return;
    let settle!: () => void;
    this.hibernationSettled = new Promise<void>((resolve) => { settle = resolve; });
    // Bounded: a strand the runner leaves running (realtime) never reports hibernating.
    const timer = setTimeout(() => settle(), HIBERNATION_SETTLE_MS);
    this.settleHibernation = () => { clearTimeout(timer); settle(); };
    this.dropForHibernation();
  }

  /** Forget the strand's database (it is closing or closed) and tell whoever holds it. */
  private dropForHibernation(): void {
    if (!this.healthStrand && this.hibernated) return;
    this.healthStrand = null;
    this.hibernated = true;
    this._startPromise = null;
    for (const h of this.strandReplacedHandlers) {
      try { h(); } catch (err) { logger.warn('strand-replaced handler failed:', err); }
    }
  }

  /**
   * Wake the hibernating health strand on the running node.  A wake rebuilds the strand, so its
   * instance (and database) is read back from the node afterwards.
   */
  private async wake(): Promise<void> {
    const node = this.running();
    const strandId = this._strandId;
    if (!strandId) throw new Error('Health strand not initialized');
    if (this.hibernationSettled) {
      await this.hibernationSettled;
      this.hibernationSettled = null;
      this.settleHibernation = null;
    }
    const started = Date.now();
    await node.wakeStrand(strandId);
    const instance = node.getStrand(strandId);
    if (!instance?.database) throw new Error('Health strand did not wake');
    this.healthStrand = instance;
    this.hibernated = false;
    logger.info(`Health strand woke in ${Date.now() - started} ms`);
    this.logAppSchema('wake');
  }

  /**
   * What App schema this record is actually running, every time it opens.
   *
   * The version this build declares and the version the strand runs are two different numbers, and
   * they part company silently: a strand records the new number before applying it, and an apply
   * that is refused leaves the database on the old schema while the record reads as new. Until
   * this line existed the only evidence of that was whatever error the missing table produced.
   */
  private logAppSchema(when: string): void {
    try {
      const state = this.healthStrand?.database?.appSchemaState();
      const recorded = this.healthStrand?.sAppInfo?.schemaVersion;
      logger.info(
        `App schema [${when}]: build declares ${SAPP_SCHEMA_VERSION}, `
        + `strand records ${recorded ?? '?'}, apply state ${state ?? 'unknown'}`,
      );
    } catch (err) {
      logger.warn('could not read app schema state:', err);
    }
  }

  private async doStart(): Promise<void> {
    this._startError = null;
    try {
      const options = await this.startOptions();
      logger.info('Party ID:', options.partyId);
      const startedAt = Date.now();
      await phone.start(options);
      logger.info(`Phone node started in ${Date.now() - startedAt} ms`);
      const node = this.running();
      logger.info(`Node started. Peer ID: ${node.peerId?.toString()} owner: ${ownerState()}`);

      // Found the health strand on the first start; every later start adopts the published row,
      // whose member key wins over the one minted here (cadre-core `foundStrand`).  Founding is an
      // owner-signed write, which the kit's owner genesis made possible at start.
      const strandId = await this.strandIdFor(options.partyId, options.formerPartyId);
      this._strandId = strandId;
      // Joined another cadre and the strand has not moved in yet: founding it here would make a
      // second strand under the same id.  It opens once the move finishes (`finishStrandMove`).
      const moving = await phone.pendingStrandMove();
      if (moving?.strandIds.includes(strandId)) throw new StrandStillMovingError();
      const { instance } = await node.foundStrand({
        strandId,
        type: 'c', // closed: the person's own machines only
        memberPrivateKey: await generateStrandMemberKey(),
        sAppConfig: HEALTH_SAPP_CONFIG,
      });
      this.healthStrand = instance;
      this.strandNode = node;
      logger.info(`Health strand ready in ${Date.now() - startedAt} ms from start:`, strandId);
      this.logAppSchema('start');
      runner.start(); // idempotent
    } catch (err) {
      this._startError = err instanceof Error ? err.message : String(err);
      logger.error('doStart failed:', this._startError);
      throw err;
    }
  }

  /**
   * The options for this start: the saved start when there is one, else a new party (the app mints
   * the party id) with health's strands in offline mode.  An install from before the phone node has
   * no saved start but a party id in AsyncStorage; it is refused with a message.
   */
  private async startOptions(): Promise<PhoneNodeOptions> {
    const saved = await phone.loadSavedStart();
    if (saved) {
      if (saved.writtenBy !== undefined && saved.writtenBy !== DATA_VERSION) {
        logger.warn(`saved start written by data version ${saved.writtenBy}, this build is ${DATA_VERSION}`);
      }
      return saved.options;
    }
    if (await AsyncStorage.getItem(LEGACY_PARTY_ID_KEY)) throw new LegacyInstallError();
    return {
      partyId: generateId(),
      bootstrapAddrs: [],
      relayAddrs: [],
      // A save resolves once it is journaled on this phone; the cadre gets it in the background, in
      // order (domain/cadre.md → Write Outcomes; the core's sync/pendingChanges follows the queue).
      strandOfflineMode: 'offline',
    };
  }

  /**
   * The health strand's id for a party: an app record in the node-local store, minted on first use.
   * In a cadre this device joined, the strand it moved from the cadre it left (`formerPartyId`) keeps
   * its id, so the record follows it.
   */
  private async strandIdFor(partyId: string, formerPartyId?: string): Promise<string> {
    const records = phone.nodeLocalRecords();
    const key = healthStrandKey(partyId);
    const existing = await records.get(key);
    if (existing) return existing;
    const moved = formerPartyId ? await records.get(healthStrandKey(formerPartyId)) : undefined;
    const id = moved ?? generateId();
    await records.set(key, id);
    await records.flush(); // on disk before the strand is founded under it
    return id;
  }

  /** The running node, or a throw. */
  private running(): CadreNode {
    const node = phone.node;
    if (!node) throw new Error('Cadre node not running');
    return node;
  }

  /** The owner key is wired (the kit settles it at start); a throw that says why when it is not. */
  private requireOwner(): void {
    const status = phone.status;
    if (status.state === 'running' && status.owner === 'enrolled') return;
    throw new Error(`This device cannot sign for the cadre yet (owner: ${ownerState()})`);
  }

  // -----------------------------------------------------------------------
  // Guest invitation (until sharing strands, M5; the cadre screen's other operations are
  // @serfab/cadre-client's, src/cadre/client.ts)
  // -----------------------------------------------------------------------

  /**
   * Mint a guest invitation to the health strand.  Needs a dialable address, which a phone gets only
   * through a relay; fails fast without one.  (Replaced by per-relationship sharing strands, M5.)
   */
  async createGuestInvitation(): Promise<{ token: string; strandId: string; expiresAt: string }> {
    await this.ensureStarted();
    const node = this.running();
    if (!this._strandId) throw new Error('Health strand not initialized');
    if (node.getMultiaddrs().length === 0) {
      throw new Error(
        'This device has no reachable address yet. Add a node to your cadre (a drone or ' +
          'server) so a guest has somewhere to connect, then try again.',
      );
    }
    this.requireOwner();
    const invitation = await node.createOpenInvitation(SAPP_ID, INVITE_EXPIRY_MS);
    await withTimeout(
      node.publishFormationInvite(invitation.token, SAPP_ID, {
        expiresAtMs: invitation.expiration.getTime(),
        strandId: this._strandId,
      }),
      CONTROL_OP_TIMEOUT_MS,
      'publishFormationInvite',
    );
    return {
      token: node.encodeInvitation(invitation),
      strandId: this._strandId,
      expiresAt: invitation.expiration.toISOString(),
    };
  }

  /**
   * Stop the node and close every database it opened (the kit's `stop`).  Saves the start as not
   * to be repeated unattended; the next `ensureStarted` starts it again.  Idempotent.
   */
  async stop(): Promise<void> {
    this.healthStrand = null;
    this.strandNode = null;
    this.reattachPending = false;
    this.hibernated = false;
    this._strandId = null;
    this._startPromise = null;
    await phone.stop();
  }

  // -----------------------------------------------------------------------
  // Data access
  // -----------------------------------------------------------------------

  /**
   * Return the health strand's Quereus Database for SQL queries.
   * Call ensureStarted() first.
   */
  getHealthDatabase(): Database {
    if (!this.healthStrand?.database) {
      throw new Error('Health strand not initialized. Call ensureStarted() first.');
    }
    return this.healthStrand.database.getDatabase();
  }

  /**
   * Subscribe to the health strand's database being replaced (the node was rebuilt or stopped): a
   * held `getHealthDatabase()` handle is closed from then on.  Returns an unsubscribe.
   */
  onStrandReplaced(handler: () => void): () => void {
    this.strandReplacedHandlers.add(handler);
    return () => { this.strandReplacedHandlers.delete(handler); };
  }

  /** The health strand's id, or null before it opens. */
  get healthStrandId(): string | null {
    return this._strandId;
  }

  /**
   * What cadre knows about one health-strand commit, by its `StampId()`: whether another
   * cadre machine holds it, and whether `onCommitHeld` will report it later. Undefined when
   * the strand is not open or the commit is unknown (wrote nothing, or too long ago).
   */
  commitDurability(transactionId: string): StrandCommitDurability | undefined {
    return this.healthStrand?.database?.commitDurability(transactionId);
  }

  /**
   * Run a bulk write (catalog import, backup restore) with the health strand in online mode, then
   * put it back in offline mode.  Offline mode queues every transaction and sends them one by one,
   * which costs each small transaction several times an online commit and leaves later saves waiting
   * behind the import (test/stack: ~68-118 ms vs ~14 ms per row, backlog drained at ~80 ms
   * each).  Stays offline when the queue is waiting for an unreachable cadre: an online commit would
   * then fail, and the offline queue still delivers the import later.
   */
  async withStrandOnline<T>(fn: () => Promise<T>): Promise<T> {
    const node = phone.node;
    const strandId = this._strandId;
    const queue = this.offlineQueue();
    const waitingForCohort = (() => {
      try { return queue?.queueState().waitingFor === 'cohort'; } catch { return false; }
    })();
    if (!node || !strandId || !queue || waitingForCohort) return fn();
    let switched = false;
    try {
      if (node.getStrandOfflineMode(strandId) === 'offline') {
        node.setStrandOfflineMode(strandId, 'online');
        switched = true;
      }
      return await fn();
    } finally {
      if (switched) {
        try { node.setStrandOfflineMode(strandId, 'offline'); } catch (err) { logger.warn('restoring offline mode failed:', err); }
      }
    }
  }

  /**
   * The health strand's large values — what a `blobref` column references.  Undefined before the
   * strand opens and while it hibernates, exactly as `getHealthDatabase()` is unusable then, so a
   * caller checks rather than holding one: hibernating and waking rebuilds the blob store beneath it.
   *
   * Put OUTSIDE any transaction.  A put is pinned under whatever transaction was open when it
   * started, and a blob put inside a transaction that the transaction never references loses its
   * bytes when that transaction ends.
   */
  blobs(): StrandBlobs | undefined {
    return this.healthStrand?.database?.blobs;
  }

  /** The health strand's offline queue (entries, status, outcomes), or undefined before it opens. */
  offlineQueue(): StrandOfflineQueue | undefined {
    return this.healthStrand?.database?.offline;
  }

  /**
   * Whether the strand is running the App schema THIS build declared, or still an earlier one.
   *
   * The version is recorded before the apply and the apply writes the strand's catalog, which
   * needs the cohort whether or not offline mode is on. So a strand whose only member is this
   * phone reports `'waiting-for-cohort'` indefinitely and the tables schema 2 added are simply
   * absent. The core asks this before touching `log_entry_documents`, so the answer reaches the
   * user as a sentence instead of a `RelationNotFoundError` per History page.
   *
   * Undefined before the strand opens, which the core reads as "no strand", not as "behind".
   */
  appSchemaState(): StrandAppSchemaState | undefined {
    return this.healthStrand?.database?.appSchemaState();
  }

  /** Every status of every health-strand transaction in the offline queue. Survives node restarts. */
  onOfflineStatus(handler: (e: StrandOfflineStatus) => void): () => void {
    this.offlineStatusHandlers.add(handler);
    return () => { this.offlineStatusHandlers.delete(handler); };
  }

  /** The health strand's offline queue state (also emitted once after a restart restores the queue). */
  onQueueState(handler: (e: StrandQueueState) => void): () => void {
    this.queueStateHandlers.add(handler);
    return () => { this.queueStateHandlers.delete(handler); };
  }

  /**
   * Subscribe to health-strand commits becoming held by the rest of their cohort (the
   * `followed` commits of `commitDurability`). Survives node restarts. Returns an unsubscribe.
   */
  onCommitHeld(handler: (transactionId: string) => void): () => void {
    this.commitHeldHandlers.add(handler);
    return () => { this.commitHeldHandlers.delete(handler); };
  }

  /** Return the control database (for Sereus Connections screen). */
  get controlDatabase(): ControlDatabase | null {
    return phone.node?.getControlDatabase() ?? null;
  }

  /** Return the CadreNode (for advanced use). */
  get cadreNode(): CadreNode | null {
    return phone.node;
  }

  /**
   * Peer IDs this node currently holds a live control-network connection to — which cadre nodes
   * are connected right now.
   */
  getConnectedControlPeerIds(): Set<string> {
    const libp2p = phone.node?.getControlNode();
    if (!libp2p) return new Set();
    return new Set(libp2p.getConnections().map((c) => c.remotePeer.toString()));
  }

  /**
   * Subscribe to control-network peer connect/disconnect.  Returns an unsubscribe function.  No-op
   * (returns a no-op) before the node is running.
   */
  onControlConnectionChange(handler: () => void): () => void {
    const libp2p = phone.node?.getControlNode();
    if (!libp2p) return () => {};
    const listener = () => handler();
    libp2p.addEventListener('peer:connect', listener);
    libp2p.addEventListener('peer:disconnect', listener);
    return () => {
      libp2p.removeEventListener('peer:connect', listener);
      libp2p.removeEventListener('peer:disconnect', listener);
    };
  }

  /** Return multiaddrs of this node (empty if not started). */
  getMultiaddrs(): string[] {
    return phone.node?.getMultiaddrs() ?? [];
  }

  // -----------------------------------------------------------------------
  // Events
  // -----------------------------------------------------------------------

  /** Subscribe to a node event on every node a start builds.  Returns an unsubscribe. */
  on<K extends keyof CadreNodeEvents>(event: K, handler: EventHandler<CadreNodeEvents[K]>): () => void {
    return phone.on(event, handler);
  }
}

/** The owner state of the running node, for logs and errors. */
function ownerState(): string {
  const status = phone.status;
  return status.state === 'running' ? status.owner : status.state;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Lightweight UUID v4. */
function generateId(): string {
  const bytes = new Uint8Array(16);
  const g = globalThis as Record<string, unknown>;
  const c = (g.crypto ?? {}) as { getRandomValues?: (buf: Uint8Array) => void };
  if (typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

export const cadreService = new CadreServiceImpl();
export default cadreService;
