import { defineClient } from '@dash/module-kit';
import manifest from '../manifest.js';
import Tile from './Tile.svelte';
import Detail from './Detail.svelte';
import Settings from './Settings.svelte';

// `Settings` replaces the generated form: an ordered list of rows with reorder buttons.
export default defineClient({ manifest, Tile, Detail, Settings });
