import { defineClient } from '@dash/module-kit';
import manifest from '../manifest.js';
import Tile from './Tile.svelte';
import Detail from './Detail.svelte';

const icons = {
  basket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h16l-1.5 9h-13z"/><path d="M8 10l3-6M16 10l-3-6"/></svg>',
};

// `detail: false` removes the shell's open-detail affordance for a tile without a detail view.
export default defineClient({ manifest, Tile, Detail, icons });
