/**
 * Choosing what to graph, through the app model.
 *
 * `computeDateRange` is pure and now lives in the core beside the model that uses it.
 */
import { computeDateRange, healthModel, type DatePreset, type GraphCreateItem } from '@serfab/health-core/model';

export type { DatePreset, GraphCreateItem };
export { computeDateRange };

export const getGraphCreateItems = (): Promise<GraphCreateItem[]> =>
  healthModel().graphs.plottableItems();
