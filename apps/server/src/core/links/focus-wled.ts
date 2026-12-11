// The focus phase -> a light preset per phase (an empty name leaves the lights alone).
import { z } from 'zod';
import type { Link } from './registry.js';

const options = z.object({
  target: z.string().default('all'),
  work: z.string().default('Focus'),
  break: z.string().default('Break'),
  idle: z.string().default(''),
});

export const focusWledLink: Link = {
  id: 'focus-wled',
  name: 'Focus lighting',
  description: 'Sets a light preset for each focus phase: work, break and idle. Leave a preset empty to do nothing for that phase.',
  needs: ['focus', 'wled'],
  defaultOn: true,
  options,
  on: {
    'focus.phase': ({ phase }, ctx) => {
      const o = ctx.options as z.infer<typeof options>;
      const preset = o[phase].trim();
      if (preset !== '') ctx.publish('wled.apply.request', { target: o.target, preset });
    },
  },
};
