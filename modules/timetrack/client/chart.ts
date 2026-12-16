import type { Overview } from '../manifest.js';

export interface StackSeries {
  label: string;
  points: Array<[number, number]>;
}

/**
 * Stacked bars out of overlapping bars: series k holds the hours of projects k..n-1, drawn largest first, so the
 * visible part of each is that project's own share. At most `max` series: the smallest projects merge into `other`.
 */
export function stackSeries(
  days: Overview['days'],
  names: Map<string, string>,
  other: string,
  max = 6,
): StackSeries[] {
  const totals = new Map<string, number>();
  for (const d of days) for (const [id, ms] of Object.entries(d.ms)) totals.set(id, (totals.get(id) ?? 0) + ms);
  const ranked = [...totals.entries()].filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const shown = ranked.slice(0, max);
  const rest = new Set(ranked.slice(max));
  const groups: Array<{ label: string; ids: Set<string> }> = shown.map((id) => ({ label: names.get(id) ?? '', ids: new Set([id]) }));
  if (rest.size > 0) {
    groups.pop();
    groups.push({ label: other, ids: new Set([...(shown[max - 1] ? [shown[max - 1] as string] : []), ...rest]) });
  }
  const own = (d: Overview['days'][number], g: { ids: Set<string> }): number => [...g.ids].reduce((s, id) => s + (d.ms[id] ?? 0), 0);
  return groups.map((g, k) => ({
    label: g.label,
    points: days.map((d): [number, number] => {
      let ms = 0;
      for (let j = k; j < groups.length; j++) ms += own(d, groups[j] as { ids: Set<string> });
      return [Date.parse(`${d.date}T12:00:00Z`) / 1000, Math.round((ms / 3_600_000) * 100) / 100];
    }),
  }));
}
