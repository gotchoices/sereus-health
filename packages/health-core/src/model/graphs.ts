/**
 * What the graph screens can read.
 *
 * `series` is live-only in practice: the fixtures carry no logged values, so the mock answers with
 * nothing. That is the honest answer — a fixture cannot invent a time series the real queries
 * would have to be able to produce — and it is why there is no contract test here.
 */
import type { GraphSeriesData, SeriesItem, SeriesRange } from '../db/graphSeries';

export type { GraphSeriesData, Series, SeriesPoint, SeriesItem, SeriesRange } from '../db/graphSeries';

/** One item a graph plots. */
export interface GraphCreateItem {
  id: string;
  name: string;
  category: string;
}

export type DatePreset = '7d' | '30d' | '90d' | 'all';

/** The date range a preset covers, as `YYYY-MM-DD` bounds. Pure; no data needed. */
export function computeDateRange(preset: DatePreset): { start: string; end: string } {
  const end = new Date();
  const endIso = end.toISOString().slice(0, 10);
  if (preset === 'all') return { start: '1970-01-01', end: endIso };
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  return { start: new Date(end.getTime() - days * 86_400_000).toISOString().slice(0, 10), end: endIso };
}

export interface GraphsModel {
  /** Every item a graph can plot. */
  plottableItems(): Promise<GraphCreateItem[]>;

  /** The per-item series over a range. */
  series(items: readonly SeriesItem[], range: SeriesRange): Promise<GraphSeriesData>;
}
