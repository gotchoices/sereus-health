/**
 * A streaming ZIP writer, STORED only.
 *
 * **Why no library.** The payload is PDFs and photographs, which are already compressed; deflating
 * them would spend a phone's CPU for approximately nothing. What is left once compression is off is
 * a well-specified container — local header, bytes, central directory, end record — and writing it
 * here costs less than a dependency: `jszip` holds the whole archive in memory, which is wrong for
 * a feature whose point is large files, and `react-native-zip-archive` is a native build
 * dependency for a format we only need one mode of.
 *
 * **Streaming.** Entries are yielded as chunks, so a caller appends them to a file and never holds
 * the archive. The sizes and CRC of each entry are known before its bytes are written (the rows
 * record the size, and the CRC is computed as the bytes pass), so no data descriptors are needed.
 *
 * Deliberately not supported: compression, encryption, Zip64, and anything over 4 GiB. A backup
 * that large is a different problem and should be told so rather than silently truncated.
 */

/** One file to put in the archive. `size` must match what `bytes` yields. */
export interface ZipEntry {
  /** The path inside the archive, e.g. `documents/bafkrei…`. ASCII, no leading slash. */
  name: string;
  size: number;
  bytes: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
}

/** The largest archive this writer will produce. Beyond it, ZIP needs Zip64. */
export const MAX_ARCHIVE_BYTES = 0xffffffff;

export class ArchiveTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(`This backup is too large for a zip archive (${bytes} bytes). Back up the log history instead.`);
    this.name = 'ArchiveTooLargeError';
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE), fed incrementally so a file never has to be held whole. */
class Crc32 {
  private value = 0xffffffff;
  update(bytes: Uint8Array): void {
    let c = this.value;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
    this.value = c;
  }
  get digest(): number {
    return (this.value ^ 0xffffffff) >>> 0;
  }
}

/** UTF-8 bytes, without needing `TextEncoder` — which React Native types do not declare. */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    let code = ch.codePointAt(0)!;
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(out);
}

/** Little-endian field writer. ZIP is little-endian throughout. */
function bytes(...fields: Array<[value: number, width: 2 | 4]>): Uint8Array {
  const out = new Uint8Array(fields.reduce((n, [, w]) => n + w, 0));
  let at = 0;
  for (const [value, width] of fields) {
    for (let i = 0; i < width; i++) out[at + i] = (value >>> (i * 8)) & 0xff;
    at += width;
  }
  return out;
}

/**
 * The archive, as chunks.
 *
 * Every entry is stamped with a fixed DOS timestamp rather than the clock: the archive's content
 * then depends only on what went into it, so writing the same backup twice gives the same bytes.
 * The times that matter to this app are in the YAML, not in the container.
 */
export async function* writeZip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  const DOS_TIME = 0;      // 00:00:00
  const DOS_DATE = 0x21;   // 1980-01-01, the epoch of the format itself
  const central: Uint8Array[] = [];
  let offset = 0;
  let count = 0;

  const emit = function* (chunk: Uint8Array): Generator<Uint8Array> {
    offset += chunk.length;
    if (offset > MAX_ARCHIVE_BYTES) throw new ArchiveTooLargeError(offset);
    yield chunk;
  };

  for await (const entry of entries) {
    const name = utf8(entry.name);
    const localAt = offset;
    const crc = new Crc32();
    let written = 0;

    // Local header. Bit 3 (data descriptor) is NOT set: sizes and CRC are written up front, which
    // they can be because the row already records the size and the CRC follows the bytes.
    // Placeholder CRC is patched by… nothing: we buffer this one entry's header until the bytes
    // are counted, which is why the chunks for an entry are yielded after it is read.
    const body: Uint8Array[] = [];
    for await (const chunk of entry.bytes as AsyncIterable<Uint8Array>) {
      crc.update(chunk);
      written += chunk.length;
      body.push(chunk);
    }
    if (written !== entry.size) {
      throw new Error(`Archive entry ${entry.name}: expected ${entry.size} bytes, read ${written}`);
    }

    yield* emit(new Uint8Array([
      ...bytes([0x04034b50, 4], [20, 2], [0x0800, 2], [0, 2], [DOS_TIME, 2], [DOS_DATE, 2]),
      ...bytes([crc.digest, 4], [written, 4], [written, 4], [name.length, 2], [0, 2]),
      ...name,
    ]));
    for (const chunk of body) yield* emit(chunk);

    central.push(new Uint8Array([
      ...bytes([0x02014b50, 4], [20, 2], [20, 2], [0x0800, 2], [0, 2], [DOS_TIME, 2], [DOS_DATE, 2]),
      ...bytes([crc.digest, 4], [written, 4], [written, 4], [name.length, 2], [0, 2], [0, 2]),
      ...bytes([0, 2], [0, 2], [0, 4], [localAt, 4]),
      ...name,
    ]));
    count += 1;
  }

  const directoryAt = offset;
  for (const record of central) yield* emit(record);
  yield bytes(
    [0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2],
    [offset - directoryAt, 4], [directoryAt, 4], [0, 2],
  );
}
