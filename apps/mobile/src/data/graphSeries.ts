/**
 * Graph series, through the app model.
 *
 * The query itself is `db/graphSeries.ts` in the core. There is no mock series and deliberately no
 * contract test: no fixture carries logged quantifier values, so an invented curve would be a
 * promise the real queries never made.
 */
import { healthModel, type GraphSeriesData, type Series, type SeriesPoint } from '@serfab/health-core/model';
import type { GraphDateRange, GraphItem } from './graphs';

export type { GraphSeriesData, Series, SeriesPoint };

export const getGraphSeries = (items: GraphItem[], range: GraphDateRange): Promise<GraphSeriesData> =>
  healthModel().graphs.series(items, range);
