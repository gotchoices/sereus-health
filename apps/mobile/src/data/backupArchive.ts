/**
 * Writing a whole-record archive to a file on this device.
 *
 * The core streams the archive as chunks (`@serfab/health-core`'s `writeWholeRecordArchive`); all
 * that is left is putting them somewhere, which is the one part that needs a platform. Chunks are
 * appended as they arrive, so a backup carrying hundreds of megabytes of documents is never held
 * in memory at once — the reason the core streams rather than returning a buffer.
 *
 * An interrupted write leaves NO file. `import-export.md` requires it, and the reason is that a
 * half-written archive someone later mistakes for a backup is worse than no backup: it is written
 * to `<name>.part` and moved into place only once it is complete.
 */
import RNFS from 'react-native-fs';
import { fromByteArray } from 'react-native-quick-base64';
import { needsArchive, writeWholeRecordArchive, type BackupData } from '@serfab/health-core';

/** Bytes buffered before each append. Fewer, larger writes; still far from holding the archive. */
const FLUSH_BYTES = 512 * 1024;

export { needsArchive };

/**
 * Write the archive to `path`. `manifest` is the app's own serialised YAML, so the file inside the
 * archive is byte-identical to the one a log-history backup would have produced.
 *
 * Throws whatever the core throws — notably `DocumentUnavailableForBackupError`, which must reach
 * the user rather than becoming a quietly incomplete archive.
 */
export async function writeArchiveFile(
  backup: BackupData,
  manifest: string,
  path: string,
): Promise<void> {
  const partial = `${path}.part`;
  await RNFS.writeFile(partial, '', 'base64');

  let buffered: Uint8Array[] = [];
  let bufferedBytes = 0;
  const flush = async (): Promise<void> => {
    if (!bufferedBytes) return;
    const joined = new Uint8Array(bufferedBytes);
    let at = 0;
    for (const chunk of buffered) { joined.set(chunk, at); at += chunk.length; }
    buffered = [];
    bufferedBytes = 0;
    await RNFS.appendFile(partial, fromByteArray(joined), 'base64');
  };

  try {
    for await (const chunk of writeWholeRecordArchive(backup, manifest)) {
      buffered.push(chunk);
      bufferedBytes += chunk.length;
      if (bufferedBytes >= FLUSH_BYTES) await flush();
    }
    await flush();
    // Only now is it a backup.
    await RNFS.moveFile(partial, path);
  } catch (err) {
    await RNFS.unlink(partial).catch(() => {});
    throw err;
  }
}
