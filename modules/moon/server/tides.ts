// Tide extremes from the Open-Meteo Marine hourly sea level. Model estimates: not for navigation.
import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';

export const TIDE_TTL_SEC = 10_000;
const TIMEOUT_MS = 15_000;
const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';

/** Hourly sea level, [UTC ISO-8601 time, metres above mean sea level]. */
export type Series = Array<[t: string, heightM: number]>;
export type Extreme = { at: string; kind: 'high' | 'low'; heightM: number };

const marineSchema = z.object({
  hourly: z.object({
    time: z.array(z.number()),
    sea_level_height_msl: z.array(z.number().nullable()),
  }),
});

const coord = (v: number): string => String(Math.round(v * 100) / 100);

export function marineUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: coord(lat),
    longitude: coord(lon),
    hourly: 'sea_level_height_msl',
    forecast_days: '7',
    timezone: 'GMT',
    timeformat: 'unixtime',
  });
  return `${MARINE_URL}?${q.toString()}`;
}

/** Seven days of hourly sea level for a point. Null heights are dropped; fewer than three samples is unusable. */
export async function fetchTides(host: HostServices, signal: AbortSignal, lat: number, lon: number): Promise<Series> {
  let raw: unknown;
  try {
    const res = await abortable(signal, host.http.fetch<unknown>(marineUrl(lat, lon), { ttlSec: TIDE_TTL_SEC, timeoutMs: TIMEOUT_MS }));
    if (res.status < 200 || res.status >= 300) throw new DashError('upstream', `Open-Meteo marine answered ${res.status}`);
    raw = res.data;
  } catch (err) {
    if (err instanceof DashError) throw err;
    throw new DashError('upstream', 'Open-Meteo marine request failed');
  }
  const parsed = marineSchema.safeParse(raw);
  if (!parsed.success) throw new DashError('upstream', 'unexpected marine response');
  const { time, sea_level_height_msl: heights } = parsed.data.hourly;
  const series: Series = [];
  for (let i = 0; i < Math.min(time.length, heights.length); i++) {
    const h = heights[i];
    if (h === null || h === undefined) continue;
    series.push([new Date((time[i] ?? 0) * 1000).toISOString(), h]);
  }
  if (series.length < 3) throw new DashError('upstream', 'no usable tide data');
  return series;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Local maxima and minima of an hourly series. Each one is refined by a parabola through the extreme sample and its
 * two neighbours, so its time and height are not limited to the hourly grid.
 */
export function extremes(series: Series): Extreme[] {
  const out: Extreme[] = [];
  const ms = series.map(([t]) => Date.parse(t));
  for (let i = 1; i + 1 < series.length; i++) {
    const y0 = series[i]?.[1] ?? NaN;
    const ym = series[i - 1]?.[1] ?? NaN;
    const yp = series[i + 1]?.[1] ?? NaN;
    const up = y0 > ym && y0 >= yp;
    const down = y0 < ym && y0 <= yp;
    if (!up && !down) continue;
    const denom = ym - 2 * y0 + yp;
    const delta = denom === 0 ? 0 : (0.5 * (ym - yp)) / denom; // in samples, between -0.5 and 0.5
    const step = ((ms[i + 1] ?? 0) - (ms[i - 1] ?? 0)) / 2;
    const at = new Date((ms[i] ?? 0) + delta * step).toISOString();
    out.push({ at, kind: up ? 'high' : 'low', heightM: round2(y0 - 0.25 * (ym - yp) * delta) });
  }
  return out;
}

/** The extremes that have not happened yet at `now`. */
export function nextExtremes(series: Series, now: Date): Extreme[] {
  const from = now.getTime();
  return extremes(series).filter((e) => Date.parse(e.at) >= from);
}
