import type { ThemeManifest } from '@dash/contract';
import { icons } from './icons.js';
import { strings } from './strings.js';

const theme: ThemeManifest = {
  id: 'hundred-acre',
  name: 'Hundred Acre Wood',
  version: '1.0.0',
  description: 'A storybook from the 1920s: cream paper, scratchy ink lines and pale watercolour washes by day, a lantern in the wood by night.',
  css: ['tokens.css', 'base.css'],
  backgrounds: [
    { id: 'wood', name: 'The wood', component: () => import('./background/Wood.svelte'), staticImage: 'background/wood-day.webp', staticImageNight: 'background/wood-night.webp' },
    { id: 'map', name: 'Map of the wood', component: () => import('./background/Map.svelte'), staticImage: 'background/map-day.webp', staticImageNight: 'background/map-night.webp' },
    { id: 'balloon', name: 'Balloon', component: () => import('./background/Balloon.svelte'), staticImage: 'background/balloon-day.webp', staticImageNight: 'background/balloon-night.webp' },
  ],
  clockFaces: [
    { id: 'honeypot', name: 'Honey pot', component: () => import('./clock/Honeypot.svelte') },
    { id: 'storybook', name: 'Storybook', component: () => import('./clock/Storybook.svelte') },
  ],
  icons,
  strings,
  chart: {
    day: { series: ['#8a5a00', '#4f6b2f', '#34607f', '#a3321f', '#7a4a6a', '#6b5a47'], grid: '#e4d8b8', axis: '#6b5a47', fill: 0.18, lineWidth: 2.25, glow: false },
    night: { series: ['#f2b84b', '#8fbf8f', '#7fb3d5', '#f08a73', '#c9a0c0', '#d8c9a0'], grid: '#26424a', axis: '#b3a88a', fill: 0.18, lineWidth: 2.25, glow: true },
  },
  pane: { durationMs: 280, in: 'ha-pane-in', out: 'ha-pane-out' },
  tiles: {
    clock: () => import('./tiles/clock.svelte'),
    weather: () => import('./tiles/weather.svelte'),
  },
};

export default theme;
