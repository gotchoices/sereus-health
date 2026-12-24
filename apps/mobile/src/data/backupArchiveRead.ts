/**
 * Reading a whole-record archive off this device.
 *
 * The core parses the container and streams each document; the one platform part is random access
 * to the file, because a zip's index sits at its end. `RNFS.read(path, length, position)` gives
 * exactly that, so a backup carrying hundreds of megabytes is read one document at a time instead
 * of being loaded whole.
 *
 * **The size comes from the picker, not from `stat`.** The document picker hands back a
 * `content://` URI, which `RNFS.read` handles (it opens a stream through the content resolver) but
 * `RNFS.stat` does not — it builds a `java.io.File` and fails with a Java NullPointerException
 * from inside the bridge, naming nothing. The picker already reports the size, so asking it is
 * both correct and cheaper.
 */
import RNFS from 'react-native-fs';
import { toByteArray } from 'react-native-quick-base64';
import { openArchive, type OpenedArchive, type ReadAt } from '@serfab/health-core';

/** Whether a picked file looks like an archive rather than the canonical YAML. */
export function looksLikeArchive(nameOrUri: string): boolean {
  return nameOrUri.toLowerCase().endsWith('.zip');
}

/** A `ReadAt` over a local file. RNFS normalises the path itself, so the URI goes in as given. */
export function fileReader(uri: string): ReadAt {
  return async (offset, length) => toByteArray(await RNFS.read(uri, length, offset, 'base64'));
}

/** Open an archive: its manifest text and where each document lives. */
export async function openArchiveFile(
  uri: string,
  size: number,
): Promise<{ archive: OpenedArchive; read: ReadAt }> {
  const read = fileReader(uri);
  return { archive: await openArchive(read, size), read };
}
