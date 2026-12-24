/**
 * Reading a whole-record archive off this device.
 *
 * The core parses the container and streams each document; the one platform part is random access
 * to the file, because a zip's index sits at its end. `RNFS.read(path, length, position)` gives
 * exactly that, so a backup carrying hundreds of megabytes is read one document at a time instead
 * of being loaded whole.
 */
import RNFS from 'react-native-fs';
import { toByteArray } from 'react-native-quick-base64';
import { openArchive, type OpenedArchive, type ReadAt } from '@serfab/health-core';

/** Whether a picked file looks like an archive rather than the canonical YAML. */
export function looksLikeArchive(nameOrUri: string): boolean {
  return nameOrUri.toLowerCase().endsWith('.zip');
}

/** A `ReadAt` over a local file, and its size. */
export async function fileReader(path: string): Promise<{ read: ReadAt; size: number }> {
  const stat = await RNFS.stat(path);
  const read: ReadAt = async (offset, length) =>
    toByteArray(await RNFS.read(path, length, offset, 'base64'));
  return { read, size: Number(stat.size) };
}

/** Open an archive at `path`: its manifest text and where each document lives. */
export async function openArchiveFile(path: string): Promise<{ archive: OpenedArchive; read: ReadAt }> {
  const { read, size } = await fileReader(path);
  return { archive: await openArchive(read, size), read };
}
