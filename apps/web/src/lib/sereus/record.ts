/**
 * This browser's health record: cadre-core's edge node over IndexedDB, and the health strand on it.
 *
 * The browser counterpart of the phone's `apps/mobile/src/services/CadreService.ts`, which runs the
 * same edge node (`createPhoneNode` is `createEdgeNode` over the phone's stores). What the two must
 * agree on — the sApp id, the schema version, the strand-id record — is the core's
 * (`@serfab/health-core` → sereus/sapp); what is here is how a tab supplies the platform
 * (ser/sereus/docs/platforms/browser.md) and the part of the phone's service a tab needs. Left out,
 * on purpose: hibernation and the lifecycle runner (a tab has no background), and joining another
 * cadre, which is step 4 of design/specs/web/STATUS.md.
 *
 * A tab has no launch form, so a record is opened from the saved start on every load. With none saved
 * there is no record in this browser, and nothing is started until the user chooses to start one
 * (`Join`): unlike the reference app, which founds a party on first load, health never makes a record
 * the user did not ask for.
 */
import {
  describeThrown,
  generateStrandMemberKey,
  resolveStunServers,
  type CadreNode,
  type StrandAppSchemaState,
  type StrandBlobs,
  type StrandCommitDurability,
  type StrandCommitHeld,
  type StrandInstance,
  type StrandOfflineQueue,
  type StrandOfflineStatus,
} from '@serfab/cadre-core';
import {
  createEdgeNode,
  DEFAULT_EDGE_NODE_NAMES,
  webrtcListenAddrs,
  type EdgeNodeOptions,
  type EdgeNodeStatus,
} from '@serfab/cadre-core/edge-node';
import type { Libp2pTransports } from '@optimystic/db-p2p';
import { webSockets } from '@libp2p/websockets';
import { circuitRelayTransport } from '@libp2p/circuit-relay-v2';
import { webRTC, webRTCDirect } from '@libp2p/webrtc';
import type { Database } from '@quereus/quereus';
import { createLogger, healthSAppConfig, healthStrandId, HEALTH_SAPP_ID } from '@serfab/health-core';
import SCHEMA_SQL from '../../../../../design/specs/domain/schema.qsql?raw';
import { closeStores, deleteStore, openJournal, openNodeStorage } from './storage';
import { browserKeyStore, browserNodeLocalKv } from './nodeLocal';

const logger = createLogger('Record');

/** The format of what this build keeps in the browser, saved with each start. Raise it when older builds cannot read it. */
const DATA_VERSION = '1';

const HEALTH_SAPP_CONFIG = healthSAppConfig(SCHEMA_SQL);

/** Relays this tab reserves on, from the build (`VITE_RELAY_ADDR`, comma-separated). None: the tab dials out only. */
const RELAY_ADDRS: string[] = (import.meta.env.VITE_RELAY_ADDR ?? '')
  .split(',')
  .map((a: string) => a.trim())
  .filter(Boolean);

const nodeLocal = browserNodeLocalKv();

/** The edge node, created once (cadre-core refuses a second over the same storage id within a page). */
const edge = createEdgeNode({
  keyStore: browserKeyStore(),
  storage: {
    id: 'health-web',
    nodeStorage: (scope) => openNodeStorage(scope),
    offlineJournal: (scope) => openJournal(scope),
    destroyScope: (scope) => deleteStore(scope),
    nodeLocal: () => nodeLocal,
    close: () => closeStores(),
  },
  transports: (relayAddrs): Libp2pTransports => {
    // Each Sereus relay is also a STUN server, for the upgrade from a relayed connection to WebRTC.
    const iceServers = resolveStunServers([...relayAddrs], import.meta.env.VITE_STUN_URLS);
    return [webSockets(), circuitRelayTransport(), webRTC({ rtcConfiguration: { iceServers } }), webRTCDirect()];
  },
  listenAddrs: webrtcListenAddrs,
  // A home machine, a development node on 127.0.0.1 and a self-run relay without TLS are all
  // addresses libp2p's browser build refuses by default (browser.md → What a tab can dial).
  allowPrivateDial: true,
  dataVersion: DATA_VERSION,
  configure: (config) => ({
    ...config,
    // Only health strands, as on the phone.
    strandFilter: { mode: 'sAppId', sAppId: HEALTH_SAPP_ID },
    // The health schema is unsigned on every target until it is signed on all of them together
    // (`healthSAppConfig`); the phone sets the same.
    requireSignedSchemas: false,
  }),
});

/** A saved start that exists but could not be read: starting a new party would orphan the one it names. */
export class UnreadableStartError extends Error {
  constructor() {
    super(
      'This browser holds a record it cannot open (its saved start could not be read). ' +
        'Clear this site\'s data to start again; the record on your other machines is unaffected.',
    );
    this.name = 'UnreadableStartError';
  }
}

export type RecordState =
  | { state: 'none' } // no record in this browser
  | { state: 'opening' }
  | { state: 'open'; partyId: string; strandId: string }
  | { state: 'failed'; message: string };

class BrowserRecord {
  private strand: StrandInstance | null = null;
  private strandNode: CadreNode | null = null;
  private strandId: string | null = null;
  private opening: Promise<void> | null = null;
  private _state: RecordState = { state: 'opening' };
  private readonly stateListeners = new Set<(s: RecordState) => void>();
  private readonly replacedHandlers = new Set<() => void>();
  private readonly commitHeldHandlers = new Set<(txId: string) => void>();
  private readonly offlineStatusHandlers = new Set<(e: StrandOfflineStatus) => void>();

  constructor() {
    // A stop or rebuild closes the node the strand runs on, and with it the strand's database: forget
    // it and tell whoever holds a handle. The next `open` attaches again.
    edge.onStatus((status: EdgeNodeStatus) => {
      const node = status.state === 'running' ? status.node : null;
      if (this.strandNode && node !== this.strandNode) {
        logger.info(`Node ${node ? 'rebuilt' : status.state}: health strand closed`);
        this.strand = null;
        this.strandNode = null;
        this.opening = null;
        for (const h of this.replacedHandlers) h();
      }
    });
    edge.on('strand:commit-held', (e: StrandCommitHeld) => {
      if (e.strandId === this.strandId) for (const h of this.commitHeldHandlers) h(e.transactionId);
    });
    edge.on('strand:offline-status', (e: StrandOfflineStatus) => {
      if (e.strandId === this.strandId) for (const h of this.offlineStatusHandlers) h(e);
    });
    edge.on('strand:app-schema-deferred', (e) => {
      if (e.strandId === this.strandId) logger.warn(`App schema apply deferred, waiting for ${e.waitingFor}`);
    });
  }

  get state(): RecordState {
    return this._state;
  }

  onState(listener: (s: RecordState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this._state);
    return () => this.stateListeners.delete(listener);
  }

  private setState(next: RecordState): void {
    this._state = next;
    for (const l of this.stateListeners) l(next);
  }

  /**
   * Whether this browser holds a record, and if so open it. Called once at load. Never founds a
   * record: with nothing saved the state is `none`, and `Join` offers to start one.
   */
  async resume(): Promise<RecordState> {
    try {
      const saved = await edge.loadSavedStart();
      if (!saved) {
        // `loadSavedStart` answers nothing for an unreadable record too; founding over it would
        // orphan the party it names (browser.md → The saved start).
        if (await nodeLocal.get(DEFAULT_EDGE_NODE_NAMES.savedStartKey)) throw new UnreadableStartError();
        this.setState({ state: 'none' });
        return this._state;
      }
      await this.open(saved.options);
    } catch (err) {
      this.fail(err);
    }
    return this._state;
  }

  /**
   * Start a new record in this browser: a new party of which this tab is the only machine, founded
   * here, with health's strand in it (story 03). Saves resolve once journaled here, as on the phone.
   */
  async startNew(): Promise<void> {
    if (this._state.state === 'open') return;
    try {
      await this.open({
        partyId: crypto.randomUUID(),
        bootstrapAddrs: [],
        relayAddrs: RELAY_ADDRS,
        origin: 'founded',
        ownerKeyLabel: 'browser',
        strandOfflineMode: 'offline',
      });
    } catch (err) {
      this.fail(err);
      throw err;
    }
  }

  private fail(err: unknown): void {
    const message = err instanceof Error ? err.message : describeThrown(err);
    logger.error('Opening the record failed:', message);
    this.setState({ state: 'failed', message });
  }

  /** Start the node (or join the start in flight) and attach the health strand. */
  private open(options: EdgeNodeOptions): Promise<void> {
    if (this.strand) return Promise.resolve();
    if (!this.opening) {
      this.opening = this.doOpen(options).catch((err) => {
        this.opening = null;
        throw err;
      });
    }
    return this.opening;
  }

  private async doOpen(options: EdgeNodeOptions): Promise<void> {
    this.setState({ state: 'opening' });
    const startedAt = Date.now();
    const node = await edge.start(options);
    const status = edge.status;
    logger.info(`Node started in ${Date.now() - startedAt} ms, owner: ${status.state === 'running' ? status.owner : status.state}`);
    const partyId = edge.options?.partyId ?? options.partyId;
    const strandId = await healthStrandId(edge.nodeLocalRecords(), partyId, () => crypto.randomUUID(), options.formerPartyId);
    this.strandId = strandId;
    // Every start calls `foundStrand`: the first founds it, a later one adopts the published row.
    const { instance } = await node.foundStrand({
      strandId,
      type: 'c', // closed: the owner's own machines only
      memberPrivateKey: await generateStrandMemberKey(),
      sAppConfig: HEALTH_SAPP_CONFIG,
    });
    this.strand = instance;
    this.strandNode = node;
    logger.info(`Health strand ready in ${Date.now() - startedAt} ms, schema ${instance.database?.appSchemaState() ?? '?'}`);
    this.setState({ state: 'open', partyId, strandId });
  }

  /** The record's database, opening the record if it is saved but not yet open. */
  async database(): Promise<Database> {
    if (!this.strand) {
      if (this._state.state === 'none') throw new Error('This browser holds no record yet.');
      const saved = await edge.loadSavedStart();
      if (!saved) throw new Error('This browser holds no record yet.');
      await this.open(saved.options);
    }
    const db = this.strand?.database;
    if (!db) throw new Error('The health strand has no database');
    return db.getDatabase();
  }

  blobs(): StrandBlobs | undefined {
    return this.strand?.database?.blobs;
  }

  offlineQueue(): StrandOfflineQueue | undefined {
    return this.strand?.database?.offline;
  }

  appSchemaState(): StrandAppSchemaState | undefined {
    return this.strand?.database?.appSchemaState();
  }

  commitDurability(txId: string): StrandCommitDurability | undefined {
    return this.strand?.database?.commitDurability(txId);
  }

  /**
   * A bulk write (catalog import, restore) with the strand in online mode, then back to offline, as on
   * the phone: offline mode sends every transaction one at a time, at several times an online commit
   * each. Stays offline when the queue is waiting for an unreachable cohort, where an online commit fails.
   */
  async withBulkWrite<T>(fn: () => Promise<T>): Promise<T> {
    const node = edge.node;
    const strandId = this.strandId;
    const queue = this.offlineQueue();
    let waiting = false;
    try {
      waiting = queue?.queueState().waitingFor === 'cohort';
    } catch {
      /* no queue state: treat as not waiting */
    }
    if (!node || !strandId || !queue || waiting) return fn();
    let switched = false;
    try {
      if (node.getStrandOfflineMode(strandId) === 'offline') {
        node.setStrandOfflineMode(strandId, 'online');
        switched = true;
      }
      return await fn();
    } finally {
      if (switched) node.setStrandOfflineMode(strandId, 'offline');
    }
  }

  onStrandReplaced(handler: () => void): () => void {
    this.replacedHandlers.add(handler);
    return () => this.replacedHandlers.delete(handler);
  }

  onCommitHeld(handler: (txId: string) => void): () => void {
    this.commitHeldHandlers.add(handler);
    return () => this.commitHeldHandlers.delete(handler);
  }

  onOfflineStatus(handler: (e: StrandOfflineStatus) => void): () => void {
    this.offlineStatusHandlers.add(handler);
    return () => this.offlineStatusHandlers.delete(handler);
  }

  /** The running node, for diagnostics; null unless open. */
  get node(): CadreNode | null {
    return edge.node;
  }
}

export const browserRecord = new BrowserRecord();
