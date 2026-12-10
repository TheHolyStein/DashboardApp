import type { ThemeManifest } from '@dash/contract';
import { icons } from './icons.js';
import { strings } from './strings.js';

const theme: ThemeManifest = {
  id: 'gloomy',
  name: 'Gloomy',
  version: '1.0.0',
  description: 'Fog, charcoal and a thin serif: an overcast noon by day, a quiet moonlit moor at night.',
  css: ['tokens.css', 'base.css'],
  backgrounds: [
    { id: 'moor', name: 'Moor', component: () => import('./background/Moor.svelte'), staticImage: 'background/moor-day.webp', staticImageNight: 'background/moor-night.webp' },
    { id: 'forest', name: 'Bare forest', component: () => import('./background/Forest.svelte'), staticImage: 'background/forest-day.webp', staticImageNight: 'background/forest-night.webp' },
    { id: 'window', name: 'Window', component: () => import('./background/Window.svelte'), staticImage: 'background/window-day.webp', staticImageNight: 'background/window-night.webp' },
    { id: 'city', name: 'City', component: () => import('./background/City.svelte'), staticImage: 'background/city-day.webp', staticImageNight: 'background/city-night.webp' },
  ],
  clockFaces: [
    { id: 'mourning', name: 'Mourning', component: () => import('./clock/Mourning.svelte') },
    { id: 'pendulum', name: 'Pendulum', component: () => import('./clock/Pendulum.svelte') },
    { id: 'almanac', name: 'Almanac', component: () => import('./clock/Almanac.svelte') },
  ],
  icons,
  strings,
  chart: {
    day: { series: ['#7a3b38', '#3f5858', '#6b5a2e', '#4a4f6b', '#5b4660', '#54555a'], grid: '#c2c3c4', axis: '#54555a', fill: 0.2, lineWidth: 1.25, glow: false },
    night: { series: ['#c67a73', '#8aa5a5', '#b8a273', '#8e95b8', '#a98bad', '#a3a2a8'], grid: '#383a40', axis: '#a3a2a8', fill: 0.2, lineWidth: 1.25, glow: false },
  },
  pane: { durationMs: 320, in: 'gloomy-pane-in', out: 'gloomy-pane-out' },
  tiles: {
    clock: () => import('./tiles/clock.svelte'),
    weather: () => import('./tiles/weather.svelte'),
    daily: () => import('./tiles/daily.svelte'),
    countdowns: () => import('./tiles/countdowns.svelte'),
  },
};

export default theme;
