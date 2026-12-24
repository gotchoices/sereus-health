/**
 * The Sereus Health app model: everything a health app's screens can read and do.
 *
 * Screens see one `HealthModel` and nothing behind it — not whether the answers come from the
 * design fixtures or from the database, and not where the database lives. **Choosing an
 * implementation is configuration, made once, outside every screen.**
 *
 * This replaces a branch at the head of every data function (`if (!USE_QUEREUS) { …mock… }`).
 * What the branches cost was not their verbosity: it was that nothing could check the two halves
 * still agreed. `contract.test.ts` runs one suite against both, so a fixture that drifts from what
 * the queries can produce fails a test instead of shipping. The shape is taleus's
 * (`packages/taleus-model`), which solved this first.
 *
 * It is health's *product* model, deliberately not a general one. A web build of the same app
 * shares it; something that is not Sereus Health builds on the query layer directly, so one
 * product's screens never leak into the core.
 */
import { createLiveCatalog } from './live/catalog';
import { createLiveEntryEditor } from './live/entryEditor';
import { createLiveGraphs } from './live/graphs';
import { createLiveLogHistory } from './live/logHistory';
import { createMockCatalog } from './mock/catalog';
import { createMockEntryEditor } from './mock/entryEditor';
import { createMockGraphs } from './mock/graphs';
import { createMockLogHistory, type Variant } from './mock/logHistory';
import type { CatalogModel } from './catalog';
import type { EntryEditorModel } from './entryEditor';
import type { GraphsModel } from './graphs';
import type { LogHistoryModel } from './logHistory';

export type { Variant } from './mock/logHistory';
export * from './logHistory';
export * from './catalog';
export * from './entryEditor';
export * from './graphs';
export * from './bundleEditor';

export interface HealthModel {
  readonly logHistory: LogHistoryModel;
  readonly catalog: CatalogModel;
  readonly entryEditor: EntryEditorModel;
  readonly graphs: GraphsModel;
}

/** The model over the registered strand host. */
export function createLiveModel(): HealthModel {
  return {
    logHistory: createLiveLogHistory(),
    catalog: createLiveCatalog(),
    entryEditor: createLiveEntryEditor(),
    graphs: createLiveGraphs(),
  };
}

/**
 * The model over the design fixtures. `variant` is read on each call rather than captured, because
 * a deep link can change it while the app runs (`?variant=empty`).
 */
export function createMockModel(variant: () => Variant = () => 'happy'): HealthModel {
  return {
    logHistory: createMockLogHistory(variant),
    catalog: createMockCatalog(variant),
    entryEditor: createMockEntryEditor(variant),
    graphs: createMockGraphs(variant),
  };
}

let current: HealthModel | null = null;

/** Choose the implementation. Called once at start-up, before any screen reads. */
export function setHealthModel(model: HealthModel): void {
  current = model;
}

/**
 * The chosen model.
 *
 * Throws rather than defaulting to one: silently serving fixtures to a target that meant to read
 * its database is the one failure that would not announce itself.
 */
export function healthModel(): HealthModel {
  if (!current) {
    throw new Error(
      'No health model set. The target must call setHealthModel(createLiveModel() | '
      + 'createMockModel()) from @serfab/health-core at start-up.',
    );
  }
  return current;
}
