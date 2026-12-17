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
 * The cadre screen's operations below are pass-throughs to the node until the screen moves onto
 * `@serfab/cadre-client` (design/specs/mobile/sereus-adoption.md, M2).
 *
 * References (gotchoices/sereus):
 *   packages/cadre-rn/README.md ("Phone node")
 *   packages/reference-app-rn/src/cadre-phone.ts, chat-strand.ts (the kit's worked example)
 *   ser/chat apps/mobile/src/host/CadreService.ts
 */

import {
  generateStrandMemberKey,
  resolveStunServers,
  type CadreNode,
  type CadreNodeEvents,
  type ControlDatabase,
  type MachineRemovalRefusal,
  type MachineRemovalResult,
  type NodeClaimPayload,
  type StrandCommitDurability,
  type StrandCommitHeld,
  type StrandInstance,
  type StrandOfflineQueue,
  type StrandOfflineStatus,
  type StrandQueueState,
} from '@serfab/cadre-core';
import {
  createPhoneNode,
  webrtcListenAddrs,
  type PhoneNodeOptions,
} from '@serfab/cadre-rn/phone-node';
import { buildNoiseCrypto, DEFAULT_NOISE_CRYPTO_MODE } from '@serfab/cadre-rn/noise-crypto';
import { CONTROL_OP_TIMEOUT_MS, withTimeout } from './cadreAsync';
import { webSockets } from '@libp2p/websockets';
import { circuitRelayTransport } from '@libp2p/circuit-relay-v2';
import { webRTC } from '@libp2p/webrtc';
import { multiaddr } from '@multiformats/multiaddr';
import { LevelDB, LevelDBWriteBatch } from 'rn-leveldb';
import type { Database } from '@quereus/quereus';
import AsyncStorage from '@react-native-async-storage/async-storage';
import SCHEMA_SQL from '../../../../design/specs/domain/schema.qsql';
import { keychainSecureStore } from './keychainSecureStore';
import { healthStrandKey, LEGACY_PARTY_ID_KEY, PHONE_NODE_NAMES } from './cadreNames';
import { createLogger } from '../util/logger';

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
const SAPP_SCHEMA_VERSION = 1;
/**
 * The format of what this build keeps on the device, saved with each start (`dataVersion`) and read
 * back as `SavedStart.writtenBy`.  Raise it when stored data stops being readable by older builds.
 */
const DATA_VERSION = '1';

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

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type EventHandler<T> = (payload: T) => void;

/** `removeNode` was refused by cadre-core's removal plan; `reason` says why. */
export class NodeRemovalRefusedError extends Error {
  constructor(readonly reason: MachineRemovalRefusal) {
    super(`Node removal refused: ${reason}`);
    this.name = 'NodeRemovalRefusedError';
  }
}

/** Outcome of enrolling a remote cadre node (see `connectToNode`). */
export type AddNodeResult = {
  /** Peer ID parsed out of the bootstrap multiaddr. */
  peerId: string;
  /** True when the drone accepted the seed over `/sereus/seed/1.0.0`. */
  delivered: boolean;
  /** Always returned, so the seed can be delivered out of band if needed. */
  encodedSeed: string;
  /** Why delivery didn't happen, when `delivered` is false. */
  reason?: string;
};

/**
 * Peer ID from a multiaddr's trailing `/p2p/<id>` segment.  The LAST such segment is the target:
 * a relayed address names the relay first and the node second.
 */
function peerIdFromMultiaddr(addr: string): string | null {
  const parts = addr.split('/p2p/');
  if (parts.length < 2) return null;
  const id = parts[parts.length - 1].split('/')[0].trim();
  return id.length > 0 ? id : null;
}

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

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

class CadreServiceImpl {
  private healthStrand: StrandInstance | null = null;
  private _strandId: string | null = null;
  /** One claim at a time (see claimNode). */
  private claiming = false;
  private _startError: string | null = null;
  private _startPromise: Promise<void> | null = null;
  /** Listeners for "a health-strand commit is now held by the rest of its cohort" (see onCommitHeld). */
  private readonly commitHeldHandlers = new Set<(transactionId: string) => void>();
  /** Listeners for the health strand's offline queue (see onOfflineStatus / onQueueState). */
  private readonly offlineStatusHandlers = new Set<(e: StrandOfflineStatus) => void>();
  private readonly queueStateHandlers = new Set<(e: StrandQueueState) => void>();

  constructor() {
    // Forwarded for the health strand only, to whoever tracks sync status (src/sync/pendingChanges.ts).
    // `phone.on` re-applies each handler to every node a start builds.
    phone.on('strand:offline-status', (e: StrandOfflineStatus) => {
      if (e.strandId !== this._strandId) return;
      for (const h of this.offlineStatusHandlers) {
        try { h(e); } catch (err) { logger.warn('offline-status handler failed:', err); }
      }
    });
    phone.on('strand:queue-state', (e: StrandQueueState) => {
      if (e.strandId !== this._strandId) return;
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
  }

  /** The kit's phone node (for `@serfab/cadre-client` and the lifecycle runner). */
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
    if (this._startPromise) return this._startPromise;
    this._startPromise = this.doStart();
    try {
      await this._startPromise;
    } catch (err) {
      this._startPromise = null;
      throw err;
    }
  }

  private async doStart(): Promise<void> {
    this._startError = null;
    try {
      const options = await this.startOptions();
      logger.info('Party ID:', options.partyId);
      await phone.start(options);
      const node = this.running();
      logger.info(`Node started. Peer ID: ${node.peerId?.toString()} owner: ${ownerState()}`);

      // Found the health strand on the first start; every later start adopts the published row,
      // whose member key wins over the one minted here (cadre-core `foundStrand`).  Founding is an
      // owner-signed write, which the kit's owner genesis made possible at start.
      const strandId = await this.strandIdFor(options.partyId);
      this._strandId = strandId;
      const { instance } = await node.foundStrand({
        strandId,
        type: 'c', // closed: the person's own machines only
        memberPrivateKey: await generateStrandMemberKey(),
        sAppConfig: HEALTH_SAPP_CONFIG,
      });
      this.healthStrand = instance;
      logger.info('Health strand ready:', strandId);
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
      // order (domain/cadre.md → Write Outcomes; src/sync/pendingChanges.ts follows the queue).
      strandOfflineMode: 'offline',
    };
  }

  /** The health strand's id for a party: an app record in the node-local store, minted on first use. */
  private async strandIdFor(partyId: string): Promise<string> {
    const records = phone.nodeLocalRecords();
    const key = healthStrandKey(partyId);
    const existing = await records.get(key);
    if (existing) return existing;
    const id = generateId();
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
  // Cadre screen operations (pass-throughs until cadre-client, M2)
  // -----------------------------------------------------------------------

  /** The owner public key, once the owner key is wired. */
  async createAuthorityKey(): Promise<{ publicKey: string }> {
    await this.ensureStarted();
    this.requireOwner();
    const publicKey = phone.ownerPublicKey();
    if (!publicKey) throw new Error('No owner key on this device');
    return { publicKey };
  }

  /**
   * Add a Linux cadre node (drone) by its multiaddr, e.g. `/ip4/<host>/tcp/4002/ws/p2p/<peerId>`:
   * `addDrone` authorizes it (an owner-signed `CadrePeer` row) and mints its seed, which is then
   * handed over the wire when the node listens for seeds, or returned to deliver out of band.
   */
  async connectToNode(addr: string): Promise<AddNodeResult> {
    const trimmed = addr.trim();
    if (!trimmed) throw new Error('Enter a bootstrap multiaddr');
    multiaddr(trimmed); // throws on a malformed address
    const dronePeerId = peerIdFromMultiaddr(trimmed);
    if (!dronePeerId) {
      throw new Error('Address must end in /p2p/<peerId> so the node can be identified');
    }
    await this.ensureStarted();
    this.requireOwner();
    const node = this.running();

    logger.info('Enrolling drone:', dronePeerId);
    const { seed, encodedSeed } = await withTimeout(
      node.addDrone({ dronePeerId, droneMultiaddrs: [trimmed] }),
      CONTROL_OP_TIMEOUT_MS,
      'addDrone',
    );
    let delivered = false;
    let reason: string | undefined;
    try {
      const res = await withTimeout(node.deliverSeed(trimmed, seed), CONTROL_OP_TIMEOUT_MS, 'deliverSeed');
      delivered = res.accepted;
      reason = res.reason;
    } catch (err) {
      reason = err instanceof Error ? err.message : String(err);
      logger.warn('seed delivery failed (deliver out of band):', reason);
    }
    logger.info(`[pairing] node=${dronePeerId} delivered=${delivered}${reason ? ` reason=${reason}` : ''}`);
    return { peerId: dronePeerId, delivered, encodedSeed, reason };
  }

  /**
   * Add a cadre node waiting to be claimed, from its decoded node code, after the user approved.
   * Throws `claimNode`'s errors untouched (`classifyClaimFailure` sorts them).  The code carries
   * the claim secret: log the peer id only.
   */
  async claimNode(payload: NodeClaimPayload): Promise<void> {
    if (this.claiming) throw new Error('A node is already being added');
    this.claiming = true;
    try {
      await this.ensureStarted();
      this.requireOwner();
      const node = this.running();
      logger.info('Claiming node:', payload.peerId);
      // claimNode bounds each dial itself; an unreachable node takes ~2 minutes to report.
      await node.claimNode(payload);
      logger.info(`[pairing] claim node=${payload.peerId} accepted=true addrs=${payload.multiaddrs.length}`);
    } finally {
      this.claiming = false;
    }
  }

  /**
   * Remove a node from the cadre with cadre-core's complete removal (`removeMachine`): its row, its
   * push token and every invitation it could come back through, and a new party key in each closed
   * strand.  A refusal throws `NodeRemovalRefusedError`.
   */
  async removeNode(peerId: string): Promise<MachineRemovalResult> {
    if (peerId === this.peerId) throw new NodeRemovalRefusedError('self');
    await this.ensureStarted();
    this.requireOwner();
    const node = this.running();
    logger.info('Removing node:', peerId);
    const result = await withTimeout(
      (async () => {
        const plan = await node.planMachineRemoval(peerId);
        if (plan.refusal) throw new NodeRemovalRefusedError(plan.refusal);
        return node.removeMachine(peerId);
      })(),
      CONTROL_OP_TIMEOUT_MS,
      'removeMachine',
    );
    logger.info(`[pairing] removed node=${peerId} invitationsWithdrawn=${result.withdrawnInvitations.length}`);
    return result;
  }

  /**
   * A seed for a node not created yet (a provider-hosted drone).  It authorizes nothing: enroll an
   * existing node with `connectToNode` or a claim instead.
   */
  async createDroneSeed(): Promise<string> {
    await this.ensureStarted();
    this.requireOwner();
    const node = this.running();
    return node.encodeSeed(await node.createSeed());
  }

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

  /** The health strand's offline queue (entries, status, outcomes), or undefined before it opens. */
  offlineQueue(): StrandOfflineQueue | undefined {
    return this.healthStrand?.database?.offline;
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
