import type { SceneEnv, Translate } from '@dash/contract';

// ---- ordering of pushed snapshots ----
/** A new server epoch (a restart) always wins, even with a lower rev; within one epoch only `rev >=` is applied. */
export function newer<T extends { epoch: string; rev: number }>(held: T | null | undefined, incoming: T): T {
  return !held || incoming.epoch !== held.epoch || incoming.rev >= held.rev ? incoming : held;
}

// ---- clock ----
export interface ClockData {
  epoch: string;
  rev: number;
  timers: Array<{ id: string; label: string; endsAt: string; durationSec: number }>;
  nextEvent: { title: string; start: string } | null;
}
export interface ClockSettings {
  face?: string;
  timeZone?: string;
  label?: string;
  showSeconds?: boolean;
  hour12?: boolean;
  showDate?: boolean;
  showNextEvent?: boolean;
}

// ---- weather ----
export type Condition = NonNullable<SceneEnv['weather']>;
export interface Forecast {
  needsSetup?: undefined;
  place: string;
  units: 'metric' | 'imperial';
  now: { tempC: number; condition: Condition };
  nextPrecip: { at: string; mm: number } | null;
  today: { minC: number; maxC: number; uvMax: number | null };
  pollen: Array<{ type: string; level: number }>;
  air: { aqi: number; band: string } | null;
}
export type WeatherData = { needsSetup: true } | Forecast;
export interface WeatherSettings {
  show?: { pollen?: boolean; air?: boolean; uv?: boolean };
}
export const forecastOf = (data: WeatherData | undefined): Forecast | undefined => (data && !data.needsSetup ? data : undefined);

export function formatTemp(c: number, units: Forecast['units'], locale: string): string {
  const imperial = units === 'imperial';
  return new Intl.NumberFormat(locale, { style: 'unit', unit: imperial ? 'fahrenheit' : 'celsius', unitDisplay: 'short', maximumFractionDigits: 0 }).format(
    imperial ? (c * 9) / 5 + 32 : c,
  );
}
export function formatPrecip(mm: number, units: Forecast['units'], locale: string): string {
  const imperial = units === 'imperial';
  return new Intl.NumberFormat(locale, { style: 'unit', unit: imperial ? 'inch' : 'millimeter', maximumFractionDigits: imperial ? 2 : 1 }).format(imperial ? mm / 25.4 : mm);
}

const CONDITION: Record<Condition, string> = { clear: 'Clear', cloudy: 'Cloudy', fog: 'Fog', drizzle: 'Drizzle', rain: 'Rain', snow: 'Snow', storm: 'Thunderstorm' };
const LEVEL = ['None', 'Very low', 'Low', 'Moderate', 'High', 'Very high'];
const BAND: Record<string, string> = { good: 'Good', fair: 'Fair', moderate: 'Moderate', poor: 'Poor', 'very-poor': 'Very poor' };
const POLLEN: Record<string, string> = { alder: 'Alder', birch: 'Birch', grass: 'Grass', mugwort: 'Mugwort', olive: 'Olive', ragweed: 'Ragweed' };
export const conditionLabel = (t: Translate, c: Condition): string => t(`m.weather.condition.${c}`, CONDITION[c]);
export const levelLabel = (t: Translate, l: number): string => t(`m.weather.level.${l}`, LEVEL[l] ?? String(l));
export const bandLabel = (t: Translate, b: string): string => t(`m.weather.band.${b}`, BAND[b] ?? b);
export const pollenLabel = (t: Translate, p: string): string => t(`m.weather.pollen.${p}`, POLLEN[p] ?? p);

// ---- moon ----
export interface MoonData {
  phase: number;
  illumination: number;
  name: string;
  nextFull: string;
  southern: boolean;
  tide?: { next: Array<{ at: string; kind: 'high' | 'low' }> } | null;
}
const PHASE: Record<string, string> = {
  new: 'New moon', 'waxing-crescent': 'Waxing crescent', 'first-quarter': 'First quarter', 'waxing-gibbous': 'Waxing gibbous', full: 'Full moon',
  'waning-gibbous': 'Waning gibbous', 'last-quarter': 'Last quarter', 'waning-crescent': 'Waning crescent',
};
export const phaseLabel = (t: Translate, name: string): string => t(`m.moon.phase.${name}`, PHASE[name] ?? name);
export const formatPercent = (fraction: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(fraction);

/** Date and time parts in the user's locale and zone. */
export function formatDate(iso: string | Date, locale: string, timeZone: string, options: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(iso));
  }
}
