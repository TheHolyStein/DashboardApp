import type { HostServices } from '@dash/contract';
import type { Snapshot } from '../../manifest.js';

export interface DailySource {
  pick(host: HostServices, date: string, signal?: AbortSignal): Promise<Snapshot>;
}

export const NEVER_ABORTED: AbortSignal = new AbortController().signal;

/** Days since the epoch for a `YYYY-MM-DD` date: a stable integer to index lists with. */
export const dayNumber = (date: string): number => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
