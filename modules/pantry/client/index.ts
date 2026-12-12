import { defineClient } from '@dash/module-kit';
import manifest from '../manifest.js';
import Tile from './Tile.svelte';
import Detail from './Detail.svelte';
import Page from './Page.svelte';

const icons = {
  pantry:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18H5z"/><path d="M5 9h14M5 15h14"/><path d="M9 6h6M9 12h6M9 18h6"/></svg>',
};

export default defineClient({ manifest, Tile, Detail, page: Page, icons });
