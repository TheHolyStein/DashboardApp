<!-- Built-in links between modules (plan 08, feature X): switch each one on or off and edit its options. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { DashError } from '@dash/contract';
  import { Button } from '@dash/ui';
  import { z } from 'zod';
  import { isForbidden } from '../../lib/admin-api.js';
  import { api } from '../../lib/api.js';
  import { t } from '../../lib/i18n.js';
  import { coerce, fillForm, issuesToErrors, type FieldSpec } from '../../lib/schema-form.js';
  import { session } from '../../lib/session.svelte.js';
  import SchemaForm from '../SchemaForm.svelte';

  type Rec = Record<string, unknown>;
  const LinkRow = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    needs: z.array(z.string()),
    enabled: z.boolean(),
    available: z.boolean(),
    missing: z.array(z.string()),
    tripped: z.boolean(),
    fields: z.array(z.custom<FieldSpec>()),
    values: z.record(z.string(), z.unknown()),
  });
  type LinkRowT = z.infer<typeof LinkRow>;

  const admin = $derived(session.me?.role === 'admin');
  let list = $state<LinkRowT[]>([]);
  let status = $state<'loading' | 'ready' | 'denied' | 'error'>('loading');
  let error = $state('');
  let editing = $state<string | null>(null);
  let form = $state<Rec>({});
  let errors = $state.raw<Record<string, string>>({});
  let general = $state('');
  let saving = $state(false);

  async function load(): Promise<void> {
    if (!admin) return;
    try {
      list = await api.get('/admin/links', z.array(LinkRow));
      status = 'ready';
    } catch (e) {
      status = isForbidden(e) ? 'denied' : 'error';
    }
  }
  onMount(() => void load());

  const replace = (row: LinkRowT): void => {
    list = list.map((x) => (x.id === row.id ? row : x));
  };

  async function toggle(l: LinkRowT): Promise<void> {
    error = '';
    try {
      replace(await api.put('/admin/links', { id: l.id, enabled: !l.enabled }, LinkRow));
    } catch (e) {
      error = isForbidden(e) ? t('admin.denied', 'You are not allowed to do this.') : t('links.toggleFailed', 'Could not change the link.');
    }
  }

  function openOptions(l: LinkRowT): void {
    if (editing === l.id) {
      editing = null;
      return;
    }
    general = '';
    errors = {};
    form = fillForm(l.fields, structuredClone($state.snapshot(l.values)));
    editing = l.id;
  }

  async function save(l: LinkRowT): Promise<void> {
    if (saving) return;
    errors = {};
    general = '';
    saving = true;
    try {
      replace(await api.put('/admin/links', { id: l.id, options: coerce(l.fields, form) }, LinkRow));
      editing = null;
    } catch (e) {
      if (e instanceof DashError && e.code === 'invalid') {
        const issues = (e.details as { issues?: Array<{ path: PropertyKey[]; message: string }> } | undefined)?.issues;
        if (issues) errors = issuesToErrors(issues);
        general = t('links.invalid', 'Some values are not valid.');
      } else {
        general = isForbidden(e) ? t('admin.denied', 'You are not allowed to do this.') : t('links.saveFailed', 'Could not save the options.');
      }
    } finally {
      saving = false;
    }
  }

  const needsText = (l: LinkRowT): string => l.missing.join(', ');
</script>

{#if admin}
  <div class="st">
    {#if status === 'denied'}
      <p role="alert">{t('admin.denied', 'You are not allowed to do this.')}</p>
    {:else if status === 'error'}
      <p role="alert">{t('admin.loadFailed', 'Could not load this list.')} <Button onclick={() => void load()}>{t('pages.retry', 'Retry')}</Button></p>
    {:else if status === 'loading'}
      <p role="status">{t('settings.loading', 'Loading…')}</p>
    {:else}
      <p class="muted">{t('links.intro', 'Links let modules work together. A link only runs while the modules it needs are installed and enabled.')}</p>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <ul class="plain">
        {#each list as l (l.id)}
          <li class="card" data-link-id={l.id}>
            <div class="row">
              <strong>{t(`links.${l.id}.name`, l.name)}</strong>
            </div>
            <p class="muted">{t(`links.${l.id}.description`, l.description)}</p>
            {#if l.tripped}
              <p class="err" role="status">{t('links.trippedNote', 'Switched off after repeated errors. It runs again after a restart.')}</p>
            {:else if !l.available}
              <p class="muted" role="status">{t('links.unavailable', 'Unavailable: needs {modules}.', { modules: needsText(l) })}</p>
            {/if}
            <div class="row">
              <label class="row">
                <input type="checkbox" role="switch" checked={l.enabled} onchange={() => void toggle(l)} />
                {t('links.enabled', 'Enabled')}
              </label>
              {#if l.fields.length > 0}
                <Button aria-expanded={editing === l.id} onclick={() => openOptions(l)}>{t('links.options', 'Options')}</Button>
              {/if}
            </div>
            {#if editing === l.id}
              <form onsubmit={(e) => { e.preventDefault(); void save(l); }}>
                <SchemaForm fields={l.fields} value={form} {errors} onChange={(v) => (form = v)} {t} moduleId={`links.${l.id}`} />
                {#if general}<p class="err" role="alert">{general}</p>{/if}
                <div class="row">
                  <Button onclick={() => (editing = null)}>{t('settings.cancel', 'Cancel')}</Button>
                  <Button type="submit" variant="primary" disabled={saving}>{t('settings.save', 'Save')}</Button>
                </div>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}
