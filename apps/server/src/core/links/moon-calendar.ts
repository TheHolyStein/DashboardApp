// The moon reaching full or new -> a pinned day in the calendar views.
import { z } from 'zod';
import type { FeatureDeps } from '../features.js';
import type { Link } from './registry.js';

const options = z.object({ onlyFull: z.boolean().default(true) });
type Name = 'full' | 'new';

/** Same window as the moon module's `phaseName`. */
const WINDOW = 0.03;
const SYNODIC_DAYS = 29.530588;
const DAY_MS = 86_400_000;

/** `full`/`new` while the phase is within the window around it, else null. */
export function principal(phase: number): Name | null {
  const p = ((phase % 1) + 1) % 1;
  if (Math.abs(p - 0.5) <= WINDOW + 1e-9) return 'full';
  if (p <= WINDOW + 1e-9 || p >= 1 - WINDOW - 1e-9) return 'new';
  return null;
}

/** The UTC day on which the phase reaches exactly full (0.5) or new (0 / 1), from where it is now. */
function dayOf(name: Name, phase: number, now: Date): string {
  const target = name === 'full' ? 0.5 : phase > 0.5 ? 1 : 0;
  return new Date(now.getTime() + (target - phase) * SYNODIC_DAYS * DAY_MS).toISOString().slice(0, 10);
}

export function moonCalendarLink(deps: Pick<FeatureDeps, 'auth'>): Link {
  return {
    id: 'moon-calendar',
    name: 'Moon phases in the calendar',
    description: 'Pins full moon (and optionally new moon) days.',
    needs: ['moon', 'calendar'],
    defaultOn: true,
    options,
    on: {
      'moon.updated': ({ phase }, ctx) => {
        const now = principal(phase);
        // Once per transition into the window: the moon module reports every few minutes.
        const last = ctx.state.get<Name | null>('window') ?? null;
        if (now === last) return;
        ctx.state.set('window', now);
        if (now === null) return;
        if (now === 'new' && (ctx.options as z.infer<typeof options>).onlyFull) return;
        const date = dayOf(now, phase, ctx.now());
        ctx.publish('pin.request', {
          sourceKey: `moon:${now}:${date}`,
          title: now === 'full' ? 'Full moon' : 'New moon',
          date,
          userIds: deps.auth.listUsers().map((u) => u.id),
        });
      },
    },
  };
}
