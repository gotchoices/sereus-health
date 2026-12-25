/**
 * Reading a ZIP, STORED only — the counterpart to `zip.ts`.
 *
 * **Random access, not a stream.** A zip's index is its central directory, which sits at the END
 * of the file, so a reader has to seek. That is expressed as a `ReadAt` the target supplies:
 * `RNFS.read(path, length, position)` on a phone, a file handle under Node. The alternative —
 * taking the whole archive as bytes — would hold a backup carrying hundreds of megabytes in memory
 * to read the one entry we want.
 *
 * **STORED only, deliberately and loudly.** We write uncompressed because the payload is already
 * compressed, so our own archives read back. An archive someone unzipped and re-zipped with a
 * desktop tool will be deflated, and this says so by name rather than producing wrong bytes.
 */

/** Read `length` bytes at `offset`. Fewer bytes than asked for means end of file. */
export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>;

export interface ZipIndexEntry {
  name: string;
  size: number;
  /** Where the local header starts. The data follows it, past a variable-length name and extra. */
  headerOffset: number;
}

export class NotAnArchiveError extends Error {
  constructor() {
    super('This file is not a zip archive.');
    this.name = 'NotAnArchiveError';
  }
}

export class CompressedArchiveError extends Error {
  constructor(readonly name: string) {
    super(
      `"${name}" inside this archive is compressed, and health only reads the uncompressed archives `
      + 'it writes. If this file was unzipped and zipped again, export a fresh backup instead.',
    );
    this.name = 'CompressedArchiveError';
  }
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
/** The End Of Central Directory record, with no comment. */
const EOCD_SIZE = 22;
/** A zip comment may be up to 64 KiB, so the record can sit that far from the end. */
const MAX_COMMENT = 0xffff;

function u16(b: Uint8Array, at: number): number {
  return b[at]! | (b[at + 1]! << 8);
}
function u32(b: Uint8Array, at: number): number {
  return (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;
}

/** Decode UTF-8 without `TextDecoder`, which React Native's types do not declare. */
export function utf8Decode(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i]!;
    if (c < 0x80) { out += String.fromCharCode(c); i += 1; }
    else if (c < 0xe0) { out += String.fromCharCode(((c & 0x1f) << 6) | (b[i + 1]! & 0x3f)); i += 2; }
    else if (c < 0xf0) {
      out += String.fromCharCode(((c & 0x0f) << 12) | ((b[i + 1]! & 0x3f) << 6) | (b[i + 2]! & 0x3f));
      i += 3;
    } else {
      const cp = ((c & 0x07) << 18) | ((b[i + 1]! & 0x3f) << 12) | ((b[i + 2]! & 0x3f) << 6) | (b[i + 3]! & 0x3f);
      out += String.fromCodePoint(cp);
      i += 4;
    }
  }
  return out;
}

/**
 * Every entry in the archive, from its central directory.
 *
 * `size` is taken from the central directory rather than the local header: the two agree in a
 * well-formed archive, and the central directory is the one a zip tool treats as authoritative.
 */
export async function readZipIndex(read: ReadAt, fileSize: number): Promise<ZipIndexEntry[]> {
  // Find the end record, scanning back over a possible comment.
  const tailLength = Math.min(fileSize, EOCD_SIZE + MAX_COMMENT);
  const tail = await read(fileSize - tailLength, tailLength);
  let eocd = -1;
  for (let i = tail.length - EOCD_SIZE; i >= 0; i--) {
    if (u32(tail, i) === EOCD_SIGNATURE) { eocd = i; break; }
  }
  if (eocd < 0) throw new NotAnArchiveError();

  const count = u16(tail, eocd + 10);
  const directorySize = u32(tail, eocd + 12);
  const directoryAt = u32(tail, eocd + 16);

  const directory = await read(directoryAt, directorySize);
  const entries: ZipIndexEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (u32(directory, at) !== CENTRAL_SIGNATURE) throw new NotAnArchiveError();
    const method = u16(directory, at + 10);
    const size = u32(directory, at + 24);
    const nameLength = u16(directory, at + 28);
    const extraLength = u16(directory, at + 30);
    const commentLength = u16(directory, at + 32);
    const headerOffset = u32(directory, at + 42);
    const name = utf8Decode(directory.subarray(at + 46, at + 46 + nameLength));
    if (method !== 0) throw new CompressedArchiveError(name);
    entries.push({ name, size, headerOffset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Bytes per read when streaming an entry out. */
const CHUNK = 256 * 1024;

/** One entry's bytes, in chunks, so a large document never has to be held whole. */
export async function* readZipEntry(read: ReadAt, entry: ZipIndexEntry): AsyncGenerator<Uint8Array> {
  const header = await read(entry.headerOffset, 30);
  if (u32(header, 0) !== LOCAL_SIGNATURE) throw new NotAnArchiveError();
  // The local header's name and extra lengths may differ from the central directory's, so the data
  // offset is computed from the LOCAL header — the one the bytes actually follow.
  const dataAt = entry.headerOffset + 30 + u16(header, 26) + u16(header, 28);

  for (let read_ = 0; read_ < entry.size; ) {
    const want = Math.min(CHUNK, entry.size - read_);
    const chunk = await read(dataAt + read_, want);
    if (chunk.length === 0) throw new Error(`Archive entry ${entry.name} ended early`);
    read_ += chunk.length;
    yield chunk;
  }
}

/** One entry's bytes as text — for the manifest, which is small and wanted whole. */
export async function readZipEntryText(read: ReadAt, entry: ZipIndexEntry): Promise<string> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of readZipEntry(read, entry)) { parts.push(chunk); total += chunk.length; }
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return utf8Decode(all);
}
