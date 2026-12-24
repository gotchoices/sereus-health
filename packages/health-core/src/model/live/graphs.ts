/** `GraphsModel` over the database. */
import { ready } from '../../sereus/host';
import { getGraphSeries, type GraphSeriesData, type SeriesItem, type SeriesRange } from '../../db/graphSeries';
import { createLiveCatalog } from './catalog';
import type { GraphCreateItem, GraphsModel } from '../graphs';

export function createLiveGraphs(): GraphsModel {
  const catalog = createLiveCatalog();
  return {
    async plottableItems(): Promise<GraphCreateItem[]> {
      // Everything in the catalog can be plotted: an item with quantifiers as values, one without
      // as occurrences. Derived from the overview rather than queried again.
      const { items } = await catalog.overview();
      return items.map((it) => ({ id: it.id, name: it.name, category: it.category }));
    },

    async series(items: readonly SeriesItem[], range: SeriesRange): Promise<GraphSeriesData> {
      await ready();
      return getGraphSeries(items, range);
    },
  };
}
