// Chores in the calendar: the calendar draws them as a virtual read-only calendar when its kv flag `showChores` is set.
import type { FeatureDeps } from '../features.js';
import type { Link } from './registry.js';

export function choresCalendarLink(deps: Pick<FeatureDeps, 'store'>): Link {
  const write = (on: boolean): Promise<void> => deps.store('calendar').set('showChores', on);
  return {
    id: 'chores-calendar',
    name: 'Chores in the calendar',
    description: 'Shows the chores that are due as a read-only calendar next to the others.',
    needs: ['todo', 'calendar'],
    defaultOn: true,
    on: {},
    start: (_ctx, active) => write(active),
    changed: (_ctx, active) => write(active),
  };
}
