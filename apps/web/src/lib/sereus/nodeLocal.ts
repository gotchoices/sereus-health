/**
 * The browser's node-local records, all in one IndexedDB database (`storage.ts` → `NODE_LOCAL_KEY`):
 *
 * - the edge node's **key store** — identity and owner key, as libp2p protobuf bytes;
 * - the edge node's **node-local records** — the saved start, and each party's records, as text;
 * - the core's own **slots** (`StrandHost.slot`) — the save queue's journal and its tracked commits.
 *
 * One database so that they share fate: clearing the site's data removes the identity, the saved start
 * and the queued saves together, and the browser then starts as a new node. A partial clear could
 * leave a new identity beside an old party's records, or a journal replaying into a record it was
 * never part of.
 *
 * The key store and the node-local store are the reference web app's
 * (ser/sereus/packages/reference-app-web/src/lib/node-local-slots.ts); the slots are health's.
 */
import { DEFAULT_IDENTITY_KEY_ID, DEFAULT_OWNER_KEY_ID, KeyStoreAccessError, type KeyId, type KeyStore } from '@serfab/cadre-core';
import type { NodeLocalKv } from '@serfab/cadre-core/edge-node';
import type { DurableSlot, HealthSlot } from '@serfab/health-core';
import { supportsStrictDurability, transactionDurability } from '@optimystic/db-p2p-storage-web';
import { NODE_LOCAL_KEY, openHandle } from './storage';

const open = () => openHandle(NODE_LOCAL_KEY);

/** `kv` keys. A persistence contract: renaming one orphans every browser's record. */
const IDENTITY_KEY = 'peer-private-key';
const OWNER_KEY = 'owner-private-key';
const KEY_STORE_PREFIX = 'keystore.';
/** Dot-free, so it cannot collide with the edge node's `<record>.<partyId>` keys. */
const SLOT_PREFIX = 'health-slot-';

function keyStoreKey(keyId: KeyId): string {
  if (keyId === DEFAULT_IDENTITY_KEY_ID) return IDENTITY_KEY;
  if (keyId === DEFAULT_OWNER_KEY_ID) return OWNER_KEY;
  return KEY_STORE_PREFIX + keyId;
}

function keyIdOf(key: string): KeyId | undefined {
  if (key === IDENTITY_KEY) return DEFAULT_IDENTITY_KEY_ID;
  if (key === OWNER_KEY) return DEFAULT_OWNER_KEY_ID;
  return key.startsWith(KEY_STORE_PREFIX) ? key.slice(KEY_STORE_PREFIX.length) : undefined;
}

/** Strict where the browser honours it: a key may found a party, and losing it orphans the party. */
const durability = () => transactionDurability(supportsStrictDurability());

/**
 * The edge node's key store. A value that is not bytes is a `KeyStoreAccessError`, never an empty slot,
 * which the identity loader or owner genesis would fill with a new key. Keys are plaintext in
 * origin-scoped IndexedDB, readable by any script on the origin (browser.md → Limits).
 */
export function browserKeyStore(): KeyStore {
  const write = async (key: string, value: Uint8Array | undefined): Promise<void> => {
    const tx = (await open()).transaction('kv', 'readwrite', { durability: durability() });
    await Promise.all([value === undefined ? tx.store.delete(key) : tx.store.put(value, key), tx.done]);
  };
  return {
    async get(keyId) {
      const key = keyStoreKey(keyId);
      const stored = await (await open()).get('kv', key);
      if (stored === undefined || stored instanceof Uint8Array) return stored;
      throw new KeyStoreAccessError(keyId, `The node-local key ${key} holds text, not key bytes`);
    },
    set: (keyId, keyMaterial) => write(keyStoreKey(keyId), keyMaterial),
    delete: (keyId) => write(keyStoreKey(keyId), undefined),
    async list() {
      const keys = await (await open()).getAllKeys('kv');
      return keys.map((k) => keyIdOf(String(k))).filter((id): id is KeyId => id !== undefined);
    },
  };
}

/**
 * The edge node's node-local store. A non-text value reads as absent, so the loader behind it
 * cold-starts rather than failing on a corrupt record. Each `put` is its own committed transaction.
 */
export function browserNodeLocalKv(): NodeLocalKv {
  return {
    async get(key) {
      const raw = await (await open()).get('kv', key);
      return typeof raw === 'string' ? raw : undefined;
    },
    async set(key, value) {
      await (await open()).put('kv', value, key);
    },
    async delete(key) {
      await (await open()).delete('kv', key);
    },
    flush: () => Promise.resolve(),
  };
}

/**
 * One of the core's device-local records (`StrandHost.slot`), as cadre-core's `DurableSlot`: `load`
 * gives the text or `undefined` when never written, and throws when the record exists but is not text;
 * `save` replaces it whole, strictly where the browser can, since a journaled save is a promise to the
 * user that it will be written.
 */
export function browserSlot(name: HealthSlot): DurableSlot {
  const key = SLOT_PREFIX + name;
  return {
    async load() {
      const raw = await (await open()).get('kv', key);
      if (raw === undefined || typeof raw === 'string') return raw;
      throw new Error(`The node-local record ${key} is not text`);
    },
    async save(text: string) {
      const tx = (await open()).transaction('kv', 'readwrite', { durability: durability() });
      await Promise.all([tx.store.put(text, key), tx.done]);
    },
  };
}
