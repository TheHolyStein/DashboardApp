<script lang="ts">
  import type { Translate } from '@dash/contract';
  import { ConfirmButton, formatDateTime } from '@dash/ui';
  import type { WirePoll } from '../manifest.js';

  interface Props {
    poll: WirePoll;
    canEdit: boolean;
    busy: boolean;
    locale: string;
    timeZone: string;
    t: Translate;
    onvote: (optionIds: string[]) => void;
    onadd: (label: string) => void;
    onclose: () => void;
    ondelete: () => void;
  }
  let { poll, canEdit, busy, locale, timeZone, t, onvote, onadd, onclose, ondelete }: Props = $props();

  let extra = $state('');
  const uid = $props.id();

  function pick(id: string): void {
    if (!poll.open) return;
    if (!poll.multiple) onvote(poll.mine.includes(id) ? [] : [id]);
    else onvote(poll.mine.includes(id) ? poll.mine.filter((m) => m !== id) : [...poll.mine, id]);
  }
</script>

<article class="card" class:closed={!poll.open}>
  <h3 class="q" data-user>{poll.question}</h3>
  <p class="meta">
    <span data-user>{poll.createdBy.name}</span>
    · {poll.anonymous ? t('m.polls.anonymous', 'Anonymous') : t('m.polls.named', 'Votes are public')}
    · {poll.multiple ? t('m.polls.multiple', 'Pick several') : t('m.polls.single', 'Pick one')}
    · <span data-value>{poll.totalVoters}</span> {t('m.polls.voters', 'voted')}
    {#if poll.open && poll.closesAt}
      · {t('m.polls.closesAt', 'closes')} <span data-value>{formatDateTime(poll.closesAt, { locale, timeZone, style: 'datetime' })}</span>
    {:else if !poll.open}
      · {t('m.polls.closedLabel', 'Closed')}
    {/if}
  </p>
  {#if poll.anonymous && poll.open}
    <p class="meta">{t('m.polls.hiddenResults', 'Results appear when the poll closes.')}</p>
  {/if}
  <ul class="opts">
    {#each poll.options as o (o.id)}
      {@const mine = poll.mine.includes(o.id)}
      <li>
        <button
          type="button"
          class="opt"
          class:mine
          role={poll.multiple ? 'checkbox' : 'radio'}
          aria-checked={mine}
          disabled={!poll.open || busy}
          onclick={() => pick(o.id)}
        >
          <span class="bar" style:width="{o.pct ?? 0}%"></span>
          <span class="label" data-user>{o.label}</span>
          {#if o.count !== undefined}<span class="num"><span data-value>{o.count}</span> · <span data-value>{o.pct}%</span></span>{/if}
        </button>
        {#if o.voters && o.voters.length > 0}
          <p class="who" data-user>{o.voters.join(', ')}</p>
        {/if}
      </li>
    {/each}
  </ul>
  {#if poll.open && poll.allowAdd && poll.options.length < 10}
    <form
      class="add"
      onsubmit={(e) => {
        e.preventDefault();
        if (extra.trim()) {
          onadd(extra.trim());
          extra = '';
        }
      }}
    >
      <label for="{uid}-extra">{t('m.polls.addOption', 'Add an option')}</label>
      <input id="{uid}-extra" bind:value={extra} maxlength="80" />
      <button type="submit" class="opt small" disabled={busy || !extra.trim()}>{t('m.polls.add', 'Add')}</button>
    </form>
  {/if}
  {#if canEdit && poll.canManage}
    <div class="manage" data-edit>
      {#if poll.open}
        <ConfirmButton label={t('m.polls.closeNow', 'Close poll')} confirmLabel={t('m.polls.confirm', 'Sure?')} variant="ghost" size="sm" onconfirm={onclose} />
      {/if}
      <ConfirmButton label={t('m.polls.delete', 'Delete')} confirmLabel={t('m.polls.confirm', 'Sure?')} size="sm" onconfirm={ondelete} />
    </div>
  {/if}
</article>

<style>
  .card { border: 1px solid var(--db-border-color); border-radius: var(--db-radius); background: var(--db-surface); padding: 0.7em; color: var(--db-fg); }
  .closed { opacity: 0.85; }
  .q { margin: 0; font-family: var(--db-font-heading); overflow-wrap: anywhere; }
  .meta, .who { color: var(--db-muted); margin: 0.2em 0 0.5em; font-size: 0.85em; }
  .who { margin: 0.1em 0 0.3em 0.5em; }
  .opts { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3em; }
  .opt {
    position: relative; display: flex; justify-content: space-between; gap: 0.6em; width: 100%; min-height: 2.4em; align-items: center;
    padding: 0.2em 0.6em; overflow: hidden; color: var(--db-fg); background: var(--db-surface-2);
    border: 1px solid var(--db-border-color); border-radius: var(--db-radius); font: inherit; text-align: start; cursor: pointer;
  }
  .opt.small { width: auto; }
  .opt:disabled { cursor: default; }
  .opt.mine { border-color: var(--db-accent); border-width: 2px; }
  .opt:focus-visible, input:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
  .bar { position: absolute; inset: 0 auto 0 0; background: var(--db-accent); opacity: 0.22; transition: width 0.3s; }
  .label, .num { position: relative; overflow-wrap: anywhere; }
  .num { white-space: nowrap; color: var(--db-muted); }
  .add { display: flex; flex-wrap: wrap; gap: 0.4em; align-items: center; margin-top: 0.5em; }
  .add input { flex: 1 1 8em; min-height: 2.2em; }
  .manage { display: flex; gap: 0.4em; margin-top: 0.6em; }
  @media (pointer: coarse) { .opt, .add input { min-height: 44px; } }
  @media (prefers-reduced-motion: reduce) { .bar { transition: none; } }
</style>
