import { defineClient } from '@dash/module-kit';
import manifest from '../manifest.js';
import Tile from './Tile.svelte';
import Detail from './Detail.svelte';
import Settings from './Settings.svelte';

// `Settings` replaces the generated form: the tile's buttons are picked from the boards and groups the server reports.
export default defineClient({ manifest, Tile, Detail, Settings });
