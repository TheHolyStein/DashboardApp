import { defineClient } from '@dash/module-kit';
import manifest from '../manifest.js';
import Detail from './Detail.svelte';
import Page from './Page.svelte';
import Tile from './Tile.svelte';

const icons = {
  recipe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h6"/></svg>',
};

// The tile links to the page itself, so the shell's open-detail affordance is off; Detail still renders one recipe by `id`.
export default defineClient({ manifest, Tile, Detail, page: Page, icons, detail: false });
