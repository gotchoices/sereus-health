import { useSyncExternalStore } from 'react';
import { cadreService, type CadreLifecycle } from '../services/CadreService';

/** The lifecycle runner's state (`CadreService.lifecycle`): resuming, or degraded after a resume timed out. */
export function useCadreLifecycle(): CadreLifecycle {
  const store = cadreService.lifecycle;
  return useSyncExternalStore(store.subscribe as (onChange: () => void) => () => void, store.get, store.get);
}
