<script lang="ts">
  import type { EditRegistry } from '../../src/lib/schema-form.js';
  import Catalog from '../../src/shell/Catalog.svelte';
  import EditBar from '../../src/shell/EditBar.svelte';
  import Pages from '../../src/shell/Pages.svelte';
  import Shortcuts from '../../src/shell/Shortcuts.svelte';

  let { modules }: { modules: EditRegistry } = $props();
  const noMatch = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
</script>

<EditBar />
<Pages {modules} matchMedia={noMatch} />
<Catalog {modules} />
<Shortcuts />
<button type="button" data-testid="outside">outside</button>
