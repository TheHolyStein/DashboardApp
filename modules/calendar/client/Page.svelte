<script lang="ts">
  // The full Calendar page: the detail views, plus the todos and planned meals of the other modules, who added what,
  // filters and an "Add" menu. Phones start on the agenda, wider screens on the week.
  import type { PageProps } from '@dash/contract';
  import { settings as settingsSchema } from '../manifest.js';
  import Detail from './Detail.svelte';

  let { data, updatedAt, stale, level, api, t, locale, timeZone, params, navigate, users, me, call }: PageProps<{ datedChangedAt?: number }> = $props();

  const phone = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 640px)').matches;
  const settings = settingsSchema.parse({ defaultView: phone ? 'agenda' : 'week' });
  const extras = $derived({ users, me, rev: data?.datedChangedAt ?? 0, navigate, call });
</script>

<Detail
  data={undefined}
  {updatedAt}
  {stale}
  {settings}
  instanceId="page"
  {level}
  mode="day"
  isOwner={true}
  {api}
  {t}
  {locale}
  {timeZone}
  {params}
  close={() => undefined}
  page={extras}
/>
