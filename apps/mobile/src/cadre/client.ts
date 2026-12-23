/**
 * The app's cadre client (`@serfab/cadre-client`), over the phone node: the model behind Sereus
 * Connections (cadrons, claim, connect, seed, removal, owner key backup, relays, reachability).
 * Node codes opened from outside the app wait in `nodeCodes.ts`.
 *
 * Created once, for the app's lifetime (ADOPTING.md → "2. Create the client").
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createCadreClient, edgeNodeHost } from '@serfab/cadre-client/sereus';
import { SecureStoreKeyStore } from '@serfab/cadre-rn/key-store';
import { cadreService } from '../services/CadreService';
import { keychainSecureStore } from '../services/keychainSecureStore';
import { createLogger } from '@serfab/health-core';

const logger = createLogger('CadreClient');

/** Where the cadron preferences (names, preferred cadrons, addresses per invitation) are kept. */
const PREFERENCES_KEY = '@health/cadronPreferences';

export const cadreClient = createCadreClient(
  edgeNodeHost(cadreService.phoneNode, {
    // The kit's key store over the same secure store the phone node uses, for the owner key backup.
    ownerKeyStore: new SecureStoreKeyStore(keychainSecureStore),
    preferences: {
      load: async () => (await AsyncStorage.getItem(PREFERENCES_KEY)) ?? undefined,
      save: (text: string) => AsyncStorage.setItem(PREFERENCES_KEY, text),
    },
  }),
  // The client logs claims by peer id only, never a code.
  { log: { info: (...args) => logger.info(...args), warn: (...args) => logger.warn(...args) } },
);
