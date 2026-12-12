import { defineClient } from '@dash/module-kit';
import manifest from '../manifest.js';
import Tile from './Tile.svelte';
import Detail from './Detail.svelte';

// Full page: `import Page from './Page.svelte'`, add `page: Page` below and `page` to the manifest (props: PageProps).
// `detail: false` removes the shell's open-detail affordance for a tile without a detail view.
export default defineClient({ manifest, Tile, Detail });
