<script lang="ts">
  import type { PageProps } from '@dash/contract';
  let { params, users, me, data, navigate }: PageProps = $props();
</script>

<div data-testid="page-body">
  <span data-testid="view">{params.view ?? 'none'}</span>
  <span data-testid="users">{users.map((u) => u.name).join(',')}</span>
  <span data-testid="me">{me}</span>
  <span data-testid="data">{JSON.stringify(data)}</span>
  <button type="button" onclick={() => navigate({ view: 'month' })}>go</button>
</div>
