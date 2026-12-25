/**
 * Documents attached to log entries: the half that moves bytes
 * (`design/specs/domain/documents.md`, story `11-documents.md`).
 *
 * The rows are `src/db/documents.ts`.  Here we put the bytes into the strand's blob service before
 * writing the row that names them, read them back out to a file the platform can open, and say
 * whether a copy exists beyond this device.
 *
 * **Why bytes cross JavaScript here.**  The stack can put and read a blob by file path without the
 * bytes ever entering JS, but that is unavailable on React Native (`pathAccess()` answers undefined;
 * sereus ticket `feat-rn-piece-store-puts-and-reads-blobs-by-file-path`).  So we stream in chunks
 * rather than materialising whole files, and branch on `pathAccess` anyway so the native path turns
 * on by itself once it lands.
 */
import { Platform, PermissionsAndroid } from 'react-native';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { pick, types, errorCodes, isErrorWithCode } from '@react-native-documents/picker';
import { launchCamera } from 'react-native-image-picker';
import { toByteArray, fromByteArray } from 'react-native-quick-base64';
import { parseBlobRef, isBlobRef } from '@serfab/cadre-core';
import { strandBlobs } from '@serfab/health-core';
import { onChangeCommitted } from '../sync/pendingChanges';
import { createLogger } from '@serfab/health-core';
import {
  createEntryDocument,
  deleteEntryDocument,
  getEntryDocuments,
  type EntryDocument,
} from '@serfab/health-core';

const logger = createLogger('entryDocuments');

/** One document's ceiling (`global/general.md` · Documents). Refused before any bytes move. */
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

/**
 * Bytes per read/write step. A multiple of 3 so each base64 step encodes whole bytes, and small
 * enough that a 25 MB document never sits in JS all at once.
 */
const CHUNK_BYTES = 240 * 1024; // 245760 = 3 × 81920

/** How long a read waits for some member to answer before giving up on a document not held here. */
const READ_WAIT_MS = 15_000;

export class DocumentTooLargeError extends Error {
  constructor(readonly size: number) {
    super(`This document is ${formatBytes(size)}. The limit is ${formatBytes(MAX_DOCUMENT_BYTES)}.`);
    this.name = 'DocumentTooLargeError';
  }
}

export class DocumentUnavailableError extends Error {
  constructor() {
    super('That document is not on this device yet, and no machine holding it could be reached.');
    this.name = 'DocumentUnavailableError';
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Picking
// ─────────────────────────────────────────────────────────────────────────────

/** A file the user chose, not yet attached. Carries a path, never bytes. */
export interface PickedDocument {
  name: string;
  mediaType: string;
  /** A path this device can read. The picker's import mode copies into app cache for this. */
  uri: string;
  size: number;
}

function guessMime(name: string | null | undefined): string {
  switch ((name ?? '').toLowerCase().split('.').pop() ?? '') {
    case 'pdf': return 'application/pdf';
    case 'png': return 'image/png';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'heic': return 'image/heic';
    case 'webp': return 'image/webp';
    default: return 'application/octet-stream';
  }
}

function extensionFor(mediaType: string | null, name: string): string {
  const fromName = name.toLowerCase().split('.').pop();
  if (fromName && fromName !== name.toLowerCase() && fromName.length <= 5) return fromName;
  switch (mediaType) {
    case 'application/pdf': return 'pdf';
    case 'image/png': return 'png';
    case 'image/heic': return 'heic';
    case 'image/webp': return 'webp';
    default: return 'jpg';
  }
}

/**
 * The display name reduced to something safe in a path, with its extension assured.
 *
 * The name a document was given is not a path and may hold separators or characters a file system
 * refuses, so it is never used as one unchanged.  It is still what the file on disk is CALLED,
 * because that name is what the platform shows when the user prints, saves or sends the document —
 * naming the file by its row id instead put a UUID in front of the user at exactly that moment.
 */
function safeFileName(doc: { name: string; mediaType: string | null }): string {
  const ext = extensionFor(doc.mediaType, doc.name);
  const base = doc.name
    .replace(/\.[^.]*$/, '')            // its own extension; `ext` puts the right one back
    .replace(/[^\w .()-]+/g, '_')       // separators and anything else unsafe in a path
    .replace(/^[. ]+|[. ]+$/g, '')      // a leading dot would hide it; trailing dots break Windows
    .slice(0, 80);
  return `${base || 'document'}.${ext}`;
}

/** Pick a document already on the device. Null if the user cancels. */
export async function pickDocumentFile(): Promise<PickedDocument | null> {
  try {
    const [file] = await pick({ type: [types.images, types.pdf], mode: 'import' });
    if (!file?.uri) return null;
    const reported = file.type ?? '';
    const mediaType = reported && reported !== 'application/octet-stream' ? reported : guessMime(file.name);
    const size = file.size ?? (await RNFS.stat(file.uri)).size;
    return { name: file.name ?? 'document', mediaType, uri: file.uri, size: Number(size) };
  } catch (e) {
    if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return null;
    throw e;
  }
}

/** Photograph a paper document. Null if the user cancels. */
export async function captureDocumentPhoto(): Promise<PickedDocument | null> {
  if (Platform.OS === 'android') {
    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Camera access',
      message: 'Allow a photo to be taken and kept with this entry?',
      buttonPositive: 'OK',
      buttonNegative: 'Cancel',
    });
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Camera permission was denied.');
  }
  // No `includeBase64`: we want the file, not its bytes in JS.
  const res = await launchCamera({ mediaType: 'photo', quality: 0.8, saveToPhotos: false });
  if (res.didCancel) return null;
  if (res.errorCode) throw new Error(res.errorMessage ?? `Camera error: ${res.errorCode}`);
  const asset = res.assets?.[0];
  if (!asset?.uri) return null;
  const size = asset.fileSize ?? Number((await RNFS.stat(asset.uri)).size);
  return {
    name: asset.fileName ?? `photo-${Date.now()}.jpg`,
    mediaType: asset.type ?? 'image/jpeg',
    uri: asset.uri,
    size,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Attaching
// ─────────────────────────────────────────────────────────────────────────────

/** Read a local file in chunks, so a whole document is never in JS at once. */
async function* streamFile(uri: string, size: number): AsyncIterable<Uint8Array> {
  for (let position = 0; position < size; position += CHUNK_BYTES) {
    const length = Math.min(CHUNK_BYTES, size - position);
    const b64 = await RNFS.read(uri, length, position, 'base64');
    if (!b64) break;
    yield toByteArray(b64);
  }
}

function requireBlobs() {
  const blobs = strandBlobs();
  if (!blobs) throw new Error('The record is not open yet. Try again in a moment.');
  return blobs;
}

/**
 * Put a picked file's bytes, then write the row naming them. Returns the new document's id.
 *
 * The put runs OUTSIDE the write lane and outside any transaction, deliberately: a blob put is
 * pinned under whatever transaction is open when it starts, and one put inside a transaction that
 * never references it loses its bytes when that transaction ends. Only the row insert is serialized.
 */
export async function attachDocument(entryId: string, picked: PickedDocument): Promise<string> {
  if (picked.size > MAX_DOCUMENT_BYTES) throw new DocumentTooLargeError(picked.size);
  const blobs = requireBlobs();

  const paths = await blobs.pathAccess();
  const started = Date.now();
  const put = paths
    ? await paths.putFile(picked.uri)
    : await blobs.put(streamFile(picked.uri, picked.size));

  // Timed because the put is the write most sensitive to storage durability: sereus 3.0 makes each
  // 256 KiB piece wait for the disk, and nobody had measured what that costs on a phone.
  logger.info(
    `attached ${picked.name} (${formatBytes(put.size)})${paths ? ' natively' : ''} in ${Date.now() - started} ms`,
  );
  return createEntryDocument({
    entryId,
    name: picked.name,
    mediaType: picked.mediaType,
    size: put.size,
    content: put.ref,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Listing, with whether a copy exists elsewhere
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Attach documents once their entry's row has landed.
 *
 * A new entry is handed to the background and its screen closes at once, so the row does not exist
 * when the user taps Save — and a document row references it.  So we wait for the commit the save
 * lane reports, then attach.  Deliberately NOT inside the screen: the user has navigated away by
 * then and a React effect would have been torn down.
 *
 * Failures are logged, not surfaced: the entry itself is saved, and there is no screen left to show
 * an error on.  A document that does not land is visibly absent from the entry.
 */
export function attachOnCommit(entryId: string, picked: readonly PickedDocument[]): void {
  if (!picked.length) return;
  const stop = onChangeCommitted((c) => {
    if (c.entryId !== entryId) return;
    stop();
    void (async () => {
      for (const p of picked) {
        try {
          await attachDocument(entryId, p);
        } catch (err) {
          logger.error(`attaching ${p.name} failed:`, err);
        }
      }
    })();
  });
}

/**
 * Whether a second copy of a document is known to exist.
 *
 * Two states only, as `global/general.md` · Documents requires. `unconfirmed` covers both "this is
 * the only copy" and "we cannot tell yet" on purpose: from the user's point of view both warrant the
 * same caution, and the one thing we must never do is dress either as a confirmed second copy. In
 * offline mode nothing about durability moves until the queue drains, so `unconfirmed` is the normal
 * state for a document just attached.
 */
export type KeepState = 'elsewhere' | 'unconfirmed';

export interface AttachedDocument extends EntryDocument {
  keep: KeepState;
}

async function keepStateOf(content: string | null): Promise<KeepState> {
  if (!content || !isBlobRef(content)) return 'unconfirmed';
  const blobs = strandBlobs();
  if (!blobs) return 'unconfirmed';
  try {
    // No `probe`: what this machine already knows. Asking the cohort on every list would put a
    // network round trip behind opening an entry, and never resolves on a phone-only record.
    const stat = await blobs.stat(parseBlobRef(content));
    return (stat.durability?.confirmed ?? 0) >= 2 ? 'elsewhere' : 'unconfirmed';
  } catch (err) {
    logger.debug('stat failed:', err);
    return 'unconfirmed';
  }
}

/** Every document on an entry, each with whether a copy exists beyond this device. */
export async function listDocuments(entryId: string): Promise<AttachedDocument[]> {
  const rows = await getEntryDocuments(entryId);
  return Promise.all(rows.map(async (row) => ({ ...row, keep: await keepStateOf(row.content) })));
}

// ─────────────────────────────────────────────────────────────────────────────
// Opening and removing
// ─────────────────────────────────────────────────────────────────────────────

const CACHE_DIR = `${RNFS.CachesDirectoryPath}/health-documents`;

/** This document's own cache directory — unique by row id, so two files may share a display name. */
function cacheDirFor(doc: { id: string }): string {
  return `${CACHE_DIR}/${doc.id}`;
}

/** Write the document out to a cache file (if it is not already there) and return its path. */
async function materialize(doc: EntryDocument): Promise<string> {
  const dir = cacheDirFor(doc);
  const path = `${dir}/${safeFileName(doc)}`;
  if (await RNFS.exists(path)) return path;
  if (!doc.content || !isBlobRef(doc.content)) throw new DocumentUnavailableError();

  const blobs = requireBlobs();
  const ref = parseBlobRef(doc.content);
  if (!(await RNFS.exists(dir))) await RNFS.mkdir(dir);

  const partial = `${path}.part`;
  try {
    const paths = await blobs.pathAccess();
    if (paths) {
      await paths.readToFile(ref, partial, { waitMs: READ_WAIT_MS });
    } else {
      await RNFS.writeFile(partial, '', 'base64');
      for await (const chunk of blobs.read(ref, { waitMs: READ_WAIT_MS })) {
        await RNFS.appendFile(partial, fromByteArray(chunk), 'base64');
      }
    }
    // Only now is it a complete file: an interrupted read must not leave something openable.
    await RNFS.moveFile(partial, path);
    return path;
  } catch (err) {
    await RNFS.unlink(partial).catch(() => {});
    logger.warn('could not read document:', err);
    throw new DocumentUnavailableError();
  }
}

/**
 * Open a document with whatever the platform uses for its type. The app renders nothing itself —
 * the same hand-off GraphView and BackupRestore already use for a graph and a backup.
 */
export async function openDocument(doc: EntryDocument): Promise<void> {
  const path = await materialize(doc);
  try {
    await Share.open({
      url: path.startsWith('file://') ? path : `file://${path}`,
      type: doc.mediaType ?? 'application/octet-stream',
      filename: doc.name,
      failOnCancel: false,
    });
  } catch (err) {
    // Dismissal is not an error (mirrors GraphView and backup export).
    logger.debug('document view dismissed or failed:', err);
  }
}

/** Remove a document from its entry. The stack reclaims the bytes once no row references them. */
export async function removeDocument(doc: EntryDocument): Promise<void> {
  await deleteEntryDocument(doc.id);
  // This device's readable copy is ours to drop; copies shared elsewhere are not reached.
  await RNFS.unlink(cacheDirFor(doc)).catch(() => {});
}
