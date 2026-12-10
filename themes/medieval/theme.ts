import type { ThemeManifest } from '@dash/contract';
import { icons } from './icons.js';
import { strings } from './strings.js';

const theme: ThemeManifest = {
  id: 'medieval',
  name: 'Medieval',
  version: '1.0.0',
  description: 'An illuminated manuscript by day, a candle-lit hall at night: parchment, double rules, burgundy and gold.',
  css: ['tokens.css', 'base.css'],
  backgrounds: [
    { id: 'map', name: 'Old map', component: () => import('./background/Map.svelte'), staticImage: 'background/map-day.webp', staticImageNight: 'background/map-night.webp' },
    { id: 'hall', name: 'Great hall', component: () => import('./background/Hall.svelte'), staticImage: 'background/hall-day.webp', staticImageNight: 'background/hall-night.webp' },
    { id: 'glass', name: 'Stained glass', component: () => import('./background/Glass.svelte'), staticImage: 'background/glass-day.webp', staticImageNight: 'background/glass-night.webp' },
    { id: 'desk', name: 'Scriptorium', component: () => import('./background/Desk.svelte'), staticImage: 'background/desk-day.webp', staticImageNight: 'background/desk-night.webp' },
  ],
  clockFaces: [
    { id: 'roman', name: 'Roman', component: () => import('./clock/Roman.svelte') },
    { id: 'sundial', name: 'Sundial', component: () => import('./clock/Sundial.svelte') },
    { id: 'tower', name: 'Tower', component: () => import('./clock/Tower.svelte') },
  ],
  icons,
  strings,
  chart: {
    day: { series: ['#7b1e1e', '#2f4f3a', '#8a5a0a', '#2c4a74', '#6a3a63', '#5a4a36'], grid: '#d3bd8b', axis: '#6a4d2e', fill: 0.15, lineWidth: 1.5, glow: false },
    night: { series: ['#d9a441', '#d4715c', '#9dbb6f', '#8fb0cf', '#c294b8', '#c9b48a'], grid: '#4a3320', axis: '#b59b69', fill: 0.15, lineWidth: 1.5, glow: false },
  },
  pane: { durationMs: 300, in: 'medieval-pane-in', out: 'medieval-pane-out' },
  tiles: {
    clock: () => import('./tiles/clock.svelte'),
    weather: () => import('./tiles/weather.svelte'),
    todo: () => import('./tiles/todo.svelte'),
    calendar: () => import('./tiles/calendar.svelte'),
    moon: () => import('./tiles/moon.svelte'),
  },
};

export default theme;
