import type { ThemeManifest } from '@dash/contract';
import { icons } from './icons.js';
import { strings } from './strings.js';

const theme: ThemeManifest = {
  id: 'middle-earth',
  name: 'Middle-earth',
  version: '1.0.0',
  description: 'Old map and storybook: pen-hatched peaks, red and black ink on aged vellum by day, silver starlight and a golden glow by night.',
  css: ['tokens.css', 'base.css'],
  backgrounds: [
    { id: 'shire', name: 'Round doors', component: () => import('./background/Shire.svelte'), staticImage: 'background/shire-day.webp', staticImageNight: 'background/shire-night.webp' },
    { id: 'mountains', name: 'Misty mountains', component: () => import('./background/Mountains.svelte'), staticImage: 'background/mountains-day.webp', staticImageNight: 'background/mountains-night.webp' },
    { id: 'map', name: 'Old map', component: () => import('./background/Map.svelte'), staticImage: 'background/map-day.webp', staticImageNight: 'background/map-night.webp' },
  ],
  clockFaces: [
    { id: 'ring', name: 'Ring', component: () => import('./clock/Ring.svelte') },
    { id: 'compass', name: 'Compass', component: () => import('./clock/Compass.svelte') },
  ],
  icons,
  strings,
  chart: {
    day: { series: ['#9a2a18', '#2d5a30', '#1f4e79', '#855200', '#6b3a78', '#4d4638'], grid: '#d6c79b', axis: '#5c4a34', fill: 0.14, lineWidth: 1.75, glow: false },
    night: { series: ['#e2b858', '#b4c6e6', '#7fd09a', '#ff8f86', '#c3a6ee', '#8fd3e6'], grid: '#1f2a4a', axis: '#9fadc8', fill: 0.14, lineWidth: 1.75, glow: true },
  },
  pane: { durationMs: 320, in: 'middle-earth-pane-in', out: 'middle-earth-pane-out' },
  tiles: {
    clock: () => import('./tiles/clock.svelte'),
    weather: () => import('./tiles/weather.svelte'),
  },
};

export default theme;
