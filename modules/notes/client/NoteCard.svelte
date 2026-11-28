<script lang="ts">
  // One note. The text is user content: it is rendered as text nodes and http(s) anchors only (never {@html}), and it
  // carries data-user so the contract suite knows it is not a label. Colours come from theme tokens.
  import type { NoteColor } from '../manifest.js';
  import { segments } from './model.js';

  let {
    text,
    color = 'default',
    pinned = false,
    author = '',
    pinLabel = 'Pinned',
    time = '',
  }: { text: string; color?: NoteColor; pinned?: boolean; author?: string; pinLabel?: string; time?: string } = $props();

  const parts = $derived(segments(text));
</script>

<article class="note" data-color={color}>
  {#if pinned}<span class="pin" aria-label={pinLabel} title={pinLabel}>●</span>{/if}
  <p class="text" data-user>{#each parts as part, i (i)}{#if part.link}<a href={part.text} target="_blank" rel="noopener noreferrer nofollow">{part.text}</a>{:else}{part.text}{/if}{/each}</p>
  {#if author || time}
    <p class="meta">
      {#if author}<span data-user>{author}</span>{/if}
      {#if time}<span data-value>{time}</span>{/if}
    </p>
  {/if}
</article>

<style>
  .note {
    position: relative;
    background: var(--db-surface-2);
    color: var(--db-fg);
    border: 1px solid var(--db-border-color);
    border-left: 4px solid var(--db-border-color);
    border-radius: var(--db-radius);
    padding: 0.4em 0.6em;
    min-width: 0;
  }
  .note[data-color='accent'] { border-left-color: var(--db-accent); }
  .note[data-color='ok'] { border-left-color: var(--db-ok); }
  .note[data-color='warn'] { border-left-color: var(--db-warn); }
  .text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .meta { margin: 0.2em 0 0; color: var(--db-muted); font-size: 0.85em; display: flex; gap: 0.6em; flex-wrap: wrap; }
  .pin { position: absolute; top: 0.3em; right: 0.4em; color: var(--db-accent); }
  a { color: var(--db-accent); }
  a:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 2px; }
</style>
