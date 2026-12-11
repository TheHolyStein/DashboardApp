// `time.sun` -> the core snapshot `core:sun`, which the clients' `sun` mode policy reads.
import type { FeatureDeps } from '../features.js';
import type { Link } from './registry.js';

type Sun = { sunrise: string; sunset: string; isDay: boolean };

export function sunThemeLink(deps: Pick<FeatureDeps, 'stream'>): Link {
  return {
    id: 'sun-theme',
    name: 'Day and night by the sun',
    description: 'Gives the browsers the current sunrise and sunset so the day/night theme can follow the sun.',
    needs: ['weather'],
    defaultOn: true,
    on: {
      'time.sun': (sun, ctx) => {
        // The stream keeps core values in memory only: remember the last one to republish it after a restart.
        ctx.state.set('sun', sun);
        deps.stream.sendCore('sun', sun);
      },
    },
    start(ctx, active) {
      const sun = ctx.state.get<Sun>('sun');
      if (active && sun) deps.stream.sendCore('sun', sun);
    },
  };
}
