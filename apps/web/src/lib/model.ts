/**
 * Which model this app reads, chosen once at start-up — the web's version of the phone's
 * `apps/mobile/src/db/index.ts`.
 *
 * Step 2 of `design/specs/web/STATUS.md` runs on the design fixtures only: no database, no node.
 * `VITE_BACKEND=live` is reserved for step 3, when the browser runs its own cadre node; until then it
 * fails loudly rather than quietly showing fixtures.
 */
import { createMockModel, setHealthModel, type Variant } from '@serfab/health-core/model';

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

export const BACKEND: 'mock' | 'live' = import.meta.env.VITE_BACKEND === 'live' ? 'live' : 'mock';

export function installModel(): void {
  if (BACKEND === 'live') {
    throw new Error('The live backend arrives with step 3 (design/specs/web/STATUS.md). Run with VITE_BACKEND=mock.');
  }
  setHealthModel(createMockModel(currentVariant));
}
