/**
 * Asking for permission to write a file the user will go and find.
 *
 * Health writes its backups to the device's Downloads folder, so the user always has a local copy
 * they can move, mail or keep — `domain/import-export.md`: "users expect 'export' to mean 'saved
 * to my device'". On older Androids that needs `WRITE_EXTERNAL_STORAGE`, which arrives in the
 * merged manifest from a dependency but is never granted until something asks for it. Nothing did,
 * so export failed with a raw `EACCES` naming a path.
 *
 * **Only API 28 and below.** From Android 10 (API 29) scoped storage ignores the permission
 * entirely: the write succeeds or fails on other grounds, and asking would show the user a dialog
 * about something that is not their decision. iOS writes to the app's own Documents folder and
 * needs nothing.
 */
import { PermissionsAndroid, Platform } from 'react-native';

/** The last Android that decides Downloads access with a runtime permission. */
const LAST_LEGACY_STORAGE_API = 28;

export type StoragePermission = 'granted' | 'denied' | 'not-required';

/**
 * Ask, if this platform needs asking. Resolves `not-required` where the question does not apply,
 * so a caller can tell "the user said no" from "there was nothing to ask".
 */
export async function requestBackupStoragePermission(): Promise<StoragePermission> {
  if (Platform.OS !== 'android') return 'not-required';
  if (Number(Platform.Version) > LAST_LEGACY_STORAGE_API) return 'not-required';

  const permission = PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE;
  if (await PermissionsAndroid.check(permission)) return 'granted';

  const result = await PermissionsAndroid.request(permission, {
    title: 'Save your backup',
    message: 'Sereus Health saves backups to your Downloads folder so you keep your own copy.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied';
}
