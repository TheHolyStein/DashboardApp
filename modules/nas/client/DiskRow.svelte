<script lang="ts">
  // One row of the disk table in the detail view.
  import type { Translate } from '@dash/contract';
  import type { NasReading } from '../server/adapter.js';
  import { formatTemp, statusLabel } from './format.js';

  let { disk, t, locale }: { disk: NasReading['disks'][number]; t: Translate; locale: string } = $props();
  const level = $derived.by(() => {
    if (disk.status === 'failed') return 'crit';
    if (disk.status === 'failing' || disk.status === 'warning') return 'warn';
    return 'ok';
  });
</script>

<tr data-status={disk.status}>
  <th scope="row" data-user>{disk.name}</th>
  <td data-user>{disk.model}</td>
  <td><span class="dot" data-level={level} aria-hidden="true"></span>{statusLabel(t, disk.status)}</td>
  <td>{statusLabel(t, disk.smart)}</td>
  <td data-value>{disk.tempC === null ? '–' : formatTemp(disk.tempC, locale)}</td>
  <td data-value>{disk.badSectors === null ? '–' : new Intl.NumberFormat(locale).format(disk.badSectors)}</td>
</tr>

<style>
  th, td { text-align: start; padding: 0.25rem 0.5rem; font-weight: normal; }
  th { font-weight: 600; }
  .dot { display: inline-block; inline-size: 0.6rem; block-size: 0.6rem; border-radius: 50%; margin-inline-end: 0.4rem; background: var(--db-ok); }
  .dot[data-level='warn'] { background: var(--db-warn); }
  .dot[data-level='crit'] { background: var(--db-crit); }
</style>
