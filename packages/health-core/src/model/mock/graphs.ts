/**
 * `GraphsModel` from the design fixtures.
 *
 * Plottable items come from the catalog fixtures. Series do not: no fixture carries logged
 * quantifier values, so there is nothing to plot and the honest answer is an empty set rather than
 * an invented curve. A screen driven into `happy` therefore shows its empty-graph state, which is
 * a state worth being able to photograph.
 */
import { createMockCatalog } from './catalog';
import type { Variant } from './logHistory';
import type { GraphCreateItem, GraphSeriesData, GraphsModel } from '../graphs';

export function createMockGraphs(variant: () => Variant): GraphsModel {
  const catalog = createMockCatalog(variant);
  return {
    async plottableItems(): Promise<GraphCreateItem[]> {
      const { items } = await catalog.overview();
      return items.map((it) => ({ id: it.id, name: it.name, category: it.category }));
    },

    async series(): Promise<GraphSeriesData> {
      return { series: [], tMin: 0, tMax: 0 };
    },
  };
}
