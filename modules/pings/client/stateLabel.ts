import type { Translate } from '@dash/contract';

/** The word for a target's state: up, down, or not yet known. */
export function stateLabel(t: Translate, up: boolean | null): string {
  if (up === true) return t('m.pings.up', 'Up');
  if (up === false) return t('m.pings.down', 'Down');
  return t('m.pings.checking', 'Checking');
}
