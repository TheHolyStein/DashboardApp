import { defineServer } from '@dash/module-kit';
import manifest from '../manifest.js';

// No server state: the links live in the instance settings, which the shell passes to the tile and the detail pane.
// Nothing here makes an outbound request, so the module has no jobs, routes or migrations.
export default defineServer({ manifest });
