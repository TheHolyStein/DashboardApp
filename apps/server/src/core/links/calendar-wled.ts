// A started calendar event tagged `wake` -> a light preset.
import { z } from 'zod';
import type { Link } from './registry.js';

const options = z.object({ target: z.string().default('all'), preset: z.string().default('Wake') });

export const calendarWledLink: Link = {
  id: 'calendar-wled',
  name: 'Wake-up light',
  description: 'When a calendar event tagged "wake" starts, applies a light preset.',
  needs: ['calendar', 'wled'],
  defaultOn: true,
  options,
  on: {
    'calendar.event.started': (event, ctx) => {
      if (!event.tags.includes('wake')) return;
      const { target, preset } = ctx.options as z.infer<typeof options>;
      ctx.publish('wled.apply.request', { target, preset });
    },
  },
};
