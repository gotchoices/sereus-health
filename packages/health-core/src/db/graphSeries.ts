/**
 * Per-item time series over a date range — the shared data behind graphing, and later correlation.
 *
 * Each item contributes either one **value** series per quantifier it has logged values for, or
 * one **occurrence** series (value 1 at each log time) when it has no logged quantifier values in
 * range — a food you simply record eating.
 */
import { getDatabase } from '../sereus/host';

export interface SeriesPoint {
  t: number;
  v: number;
}

export interface Series {
  itemId: string;
  label: string;
  /** `value` = a logged quantifier over time; `occurrence` = the item was logged, with no quantifier. */
  kind: 'value' | 'occurrence';
  points: SeriesPoint[];
  min: number;
  max: number;
}

export interface GraphSeriesData {
  series: Series[];
  tMin: number;
  tMax: number;
}

export interface SeriesItem {
  id: string;
  name: string;
}

export interface SeriesRange {
  start: string;
  end: string;
}

/** Zoneless stored datetime → epoch ms. The stored instant is UTC (`domain/rules.md` · Time). */
function tsToMs(ts: string): number {
  return new Date(ts.endsWith('Z') ? ts : `${ts}Z`).getTime();
}

export async function getGraphSeries(
  items: readonly SeriesItem[],
  range: SeriesRange,
): Promise<GraphSeriesData> {
  if (items.length === 0) return { series: [], tMin: 0, tMax: 0 };

  const db = await getDatabase();
  const lo = `${range.start}T00:00:00`;
  const hi = `${range.end}T23:59:59.999`;
  const series: Series[] = [];

  for (const item of items) {
    const byQuantifier = new Map<string, SeriesPoint[]>();
    for await (const r of db.eval(
      `SELECT e.timestamp AS ts, iq.name AS qname, qv.value AS val
       FROM log_entry_quantifier_values qv
       JOIN log_entries e ON e.id = qv.entry_id
       JOIN item_quantifiers iq ON iq.id = qv.quantifier_id
       WHERE qv.item_id = ? AND e.timestamp >= ? AND e.timestamp <= ?
       ORDER BY e.timestamp ASC`,
      [item.id, lo, hi],
    )) {
      const name = r.qname as string;
      const points = byQuantifier.get(name) ?? [];
      points.push({ t: tsToMs(r.ts as string), v: r.val as number });
      byQuantifier.set(name, points);
    }

    if (byQuantifier.size > 0) {
      // The quantifier's name only joins the label when there is more than one to tell apart.
      const many = byQuantifier.size > 1;
      for (const [name, points] of byQuantifier) {
        const values = points.map((p) => p.v);
        series.push({
          itemId: item.id,
          label: many ? `${item.name} · ${name}` : item.name,
          kind: 'value',
          points,
          min: Math.min(...values),
          max: Math.max(...values),
        });
      }
      continue;
    }

    const points: SeriesPoint[] = [];
    for await (const r of db.eval(
      `SELECT e.timestamp AS ts
       FROM log_entry_items lei
       JOIN log_entries e ON e.id = lei.entry_id
       WHERE lei.item_id = ? AND e.timestamp >= ? AND e.timestamp <= ?
       ORDER BY e.timestamp ASC`,
      [item.id, lo, hi],
    )) {
      points.push({ t: tsToMs(r.ts as string), v: 1 });
    }
    if (points.length > 0) {
      series.push({ itemId: item.id, label: item.name, kind: 'occurrence', points, min: 1, max: 1 });
    }
  }

  let tMin = Infinity;
  let tMax = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      if (p.t < tMin) tMin = p.t;
      if (p.t > tMax) tMax = p.t;
    }
  }
  // Nothing in range: a zero span, which a renderer reads as "no axis" rather than as infinities.
  if (!isFinite(tMin)) return { series, tMin: 0, tMax: 0 };
  return { series, tMin, tMax };
}
