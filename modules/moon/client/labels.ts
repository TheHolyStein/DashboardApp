import type { Translate } from '@dash/contract';
import { formatDateTime as formatInstant } from '@dash/ui';
import type { PhaseName, TideExtreme } from '../manifest.js';

export const PHASE_FALLBACK: Record<PhaseName, string> = {
  new: 'New moon',
  'waxing-crescent': 'Waxing crescent',
  'first-quarter': 'First quarter',
  'waxing-gibbous': 'Waxing gibbous',
  full: 'Full moon',
  'waning-gibbous': 'Waning gibbous',
  'last-quarter': 'Last quarter',
  'waning-crescent': 'Waning crescent',
};

export const phaseLabel = (t: Translate, name: PhaseName): string => t(`m.moon.phase.${name}`, PHASE_FALLBACK[name]);

export const tideKindLabel = (t: Translate, kind: TideExtreme['kind']): string =>
  kind === 'high' ? t('m.moon.highTide', 'High tide') : t('m.moon.lowTide', 'Low tide');

// Times and dates are shown in the user's own zone; numbers use the user's locale. Never the browser's defaults.
export const formatTime = (iso: string, locale: string, timeZone: string): string =>
  formatInstant(iso, { locale, timeZone, style: 'time' });

export const formatDateTime = (iso: string, locale: string, timeZone: string): string =>
  new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(
    new Date(iso),
  );

/** Moon dates for the next full and new moon: a calendar day. */
export const formatDay = (iso: string, locale: string, timeZone: string): string =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone }).format(new Date(iso));

export const formatPercent = (fraction: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(fraction);

export const formatHeight = (metres: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'unit', unit: 'meter', maximumFractionDigits: 1 }).format(metres);
