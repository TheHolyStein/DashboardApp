import type { ThemeManifest } from '@dash/contract';
import { icons } from './icons.js';
import { strings } from './strings.js';

const theme: ThemeManifest = {
  id: 'space',
  name: 'Space',
  version: '1.0.0',
  description: 'Ship console in deep space: cut corners and cyan glow at night, ice-white station daylight by day.',
  css: ['tokens.css', 'base.css'],
  backgrounds: [
    { id: 'starfield', name: 'Starfield', component: () => import('./background/Starfield.svelte'), staticImage: 'background/starfield-day.webp', staticImageNight: 'background/starfield-night.webp' },
    { id: 'nebula', name: 'Nebula', component: () => import('./background/Nebula.svelte'), staticImage: 'background/nebula-day.webp', staticImageNight: 'background/nebula-night.webp' },
    { id: 'planet', name: 'Planet', component: () => import('./background/Planet.svelte'), staticImage: 'background/planet-day.webp', staticImageNight: 'background/planet-night.webp' },
    { id: 'station', name: 'Station window', component: () => import('./background/Station.svelte'), staticImage: 'background/station-day.webp', staticImageNight: 'background/station-night.webp' },
  ],
  clockFaces: [
    { id: 'segment', name: 'Segment', component: () => import('./clock/Segment.svelte') },
    { id: 'orbit', name: 'Orbit', component: () => import('./clock/Orbit.svelte') },
    { id: 'stardate', name: 'Stardate', component: () => import('./clock/Stardate.svelte') },
  ],
  icons,
  strings,
  chart: {
    day: { series: ['#0077b6', '#6a4fd8', '#0a7a53', '#b3470a', '#c2244a', '#3c5a99'], grid: '#cfdcec', axis: '#4f6080', fill: 0.12, lineWidth: 1.75, glow: false },
    night: { series: ['#4de3ff', '#b388ff', '#3ddc97', '#ffc857', '#ff6b8a', '#7aa2ff'], grid: '#1c2750', axis: '#93a6d3', fill: 0.12, lineWidth: 1.75, glow: true },
  },
  pane: { durationMs: 220, in: 'space-pane-in', out: 'space-pane-out' },
  tiles: {
    clock: () => import('./tiles/clock.svelte'),
    weather: () => import('./tiles/weather.svelte'),
    network: () => import('./tiles/network.svelte'),
    moon: () => import('./tiles/moon.svelte'),
  },
};

export default theme;
