import type { Translate } from '@dash/contract';
import type { Health, SetupHint } from '../server/adapter.js';

/** The theme token a status shows in. Text stays in the foreground colour; the token colours the badge border and dot. */
export const TOKEN: Record<Health, string> = { ok: 'var(--db-ok)', degraded: 'var(--db-warn)', failed: 'var(--db-crit)' };

const STATUS: Record<string, string> = {
  ok: 'Healthy',
  degraded: 'Degraded',
  failed: 'Failed',
  normal: 'Normal',
  warning: 'Warning',
  failing: 'Failing',
  crashed: 'Crashed',
  unknown: 'Unknown',
};

export const statusLabel = (t: Translate, s: string): string => t(`m.nas.status.${s}`, STATUS[s] ?? 'Unknown');

export function hintLabel(t: Translate, hint: SetupHint, owner: boolean): string {
  if (!owner) return t('m.nas.notSetUp', 'Not set up yet');
  switch (hint) {
    case 'host':
      return t('m.nas.hint.host', 'Set the NAS address in the module settings');
    case 'account':
      return t('m.nas.hint.account', 'Set the read-only account in the module settings');
    case 'password':
      return t('m.nas.hint.password', 'The NAS password is not set');
    case 'selfSigned':
      return t('m.nas.hint.selfSigned', 'Self-signed certificates are not supported yet');
    case 'snmpPending':
      return t('m.nas.hint.snmp', 'SNMP adapter pending');
  }
}

const unit = (locale: string, u: string, v: number, digits = 1): string =>
  new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'short', maximumFractionDigits: digits }).format(v);

export function formatBytes(bytes: number, locale: string): string {
  if (bytes >= 1e12) return unit(locale, 'terabyte', bytes / 1e12, 2);
  if (bytes >= 1e9) return unit(locale, 'gigabyte', bytes / 1e9, 1);
  return unit(locale, 'megabyte', bytes / 1e6, 0);
}

export const formatTemp = (c: number, locale: string): string => unit(locale, 'celsius', c, 0);

export const formatPct = (pct: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(pct / 100);

export function formatUptime(sec: number, locale: string): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  return days > 0 ? `${unit(locale, 'day', days, 0)} ${unit(locale, 'hour', hours, 0)}` : unit(locale, 'hour', hours, 0);
}
