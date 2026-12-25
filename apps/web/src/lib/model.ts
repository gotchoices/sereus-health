/**
 * Which model this app reads, chosen once at start-up — the web's version of the phone's
 * `apps/mobile/src/db/index.ts`.
 *
 * `live` (the default) is this browser's own record: cadre-core's edge node over IndexedDB
 * (`$lib/sereus`). `VITE_BACKEND=mock` (`yarn dev:mock`) shows the design fixtures instead, with no
 * node, and `?variant=` picks the fixture set as on the phone.
 */
import { createLiveModel, createMockModel, setHealthModel, type Variant } from '@serfab/health-core/model';

const VARIANTS: readonly Variant[] = ['happy', 'empty', 'error'];

/**
 * The fixture set to show, from `?variant=` on the current address — the same side channel the phone
 * reads from `health://screen/<Route>?variant=` (`design/specs/web/navigation.md` → Addresses).
 * Read on every call, so changing the address changes the data without a reload.
 */
export function currentVariant(): Variant {
  const v = new URLSearchParams(window.location.search).get('variant');
  return VARIANTS.includes(v as Variant) ? (v as Variant) : 'happy';
}

export const BACKEND: 'mock' | 'live' = import.meta.env.VITE_BACKEND === 'mock' ? 'mock' : 'live';

/**
 * Install the model. The live one loads the stack on demand, so a mock build never evaluates libp2p.
 * Resolves once the model is in place; for live, also once this browser knows whether it holds a
 * record (`$lib/sereus/record` → `resume`).
 */
export async function installModel(): Promise<void> {
  if (BACKEND === 'mock') {
    setHealthModel(createMockModel(currentVariant));
    return;
  }
  const [{ installBrowserHost }, { browserRecord }] = await Promise.all([
    import('$lib/sereus/host'),
    import('$lib/sereus/record'),
  ]);
  installBrowserHost();
  setHealthModel(createLiveModel());
  await browserRecord.resume();
}
