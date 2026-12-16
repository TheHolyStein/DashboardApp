<script lang="ts">
  // Original code-drawn pet. Shapes only; colours come from theme tokens. The mood changes the face.
  import type { Mood, Species } from '../pet.js';

  let { species, mood, label }: { species: Species; mood: Mood; label: string } = $props();
</script>

<svg viewBox="0 0 100 100" role="img" aria-label={label} class="art" data-mood={mood}>
  <g class="bob">
    <ellipse cx="50" cy="92" rx="26" ry="4" class="shadow" />
    {#if species === 'cat'}
      <polygon points="24,40 28,12 46,30" class="body" />
      <polygon points="76,40 72,12 54,30" class="body" />
      <polygon points="29,34 30,21 40,30" class="inner" />
      <polygon points="71,34 70,21 60,30" class="inner" />
    {:else if species === 'dog'}
      <ellipse cx="22" cy="48" rx="9" ry="20" class="body" transform="rotate(12 22 48)" />
      <ellipse cx="78" cy="48" rx="9" ry="20" class="body" transform="rotate(-12 78 48)" />
    {/if}
    <ellipse cx="50" cy="58" rx="32" ry="30" class="body" />
    <ellipse cx="50" cy="62" rx="22" ry="20" class="inner" />
    {#if species === 'cat'}
      <path d="M22 62 L8 58 M22 68 L8 70 M78 62 L92 58 M78 68 L92 70" class="line" />
    {/if}
    {#if species === 'dog'}
      <ellipse cx="50" cy="64" rx="6" ry="4" class="nose" />
    {/if}
    {#if mood === 'happy'}
      <path d="M36 54 Q40 48 44 54 M56 54 Q60 48 64 54" class="line" />
      <path d="M42 68 Q50 78 58 68" class="line" />
    {:else if mood === 'content'}
      <circle cx="40" cy="54" r="2.5" class="dot" />
      <circle cx="60" cy="54" r="2.5" class="dot" />
      <path d="M44 69 Q50 73 56 69" class="line" />
    {:else if mood === 'hungry'}
      <circle cx="40" cy="54" r="2.5" class="dot" />
      <circle cx="60" cy="54" r="2.5" class="dot" />
      <ellipse cx="50" cy="70" rx="4" ry="5" class="dot" />
    {:else if mood === 'tired'}
      <path d="M35 55 H45 M55 55 H65" class="line" />
      <path d="M45 70 H55" class="line" />
      <text x="72" y="30" class="z" aria-hidden="true">z</text>
    {:else}
      <circle cx="40" cy="54" r="2.5" class="dot" />
      <circle cx="60" cy="54" r="2.5" class="dot" />
      <path d="M43 73 Q50 66 57 73" class="line" />
      <path d="M62 59 Q64 63 62 65" class="tear" />
    {/if}
  </g>
</svg>

<style>
  .art {
    width: 100%;
    height: 100%;
    max-height: 9rem;
    overflow: visible;
  }
  .body {
    fill: var(--db-accent);
    stroke: var(--db-fg);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .inner {
    fill: var(--db-surface);
    stroke: none;
  }
  .shadow {
    fill: var(--db-fg);
    opacity: 0.15;
  }
  .line,
  .tear {
    fill: none;
    stroke: var(--db-fg);
    stroke-width: 2.5;
    stroke-linecap: round;
  }
  .tear {
    stroke: var(--db-fg-muted, var(--db-muted));
  }
  .dot,
  .nose {
    fill: var(--db-fg);
  }
  .z {
    fill: var(--db-fg);
    font-size: 14px;
    font-weight: 700;
  }
  .bob {
    animation: bob 3.2s ease-in-out infinite;
    transform-origin: 50% 90%;
  }
  @keyframes bob {
    50% {
      transform: translateY(-2px) scaleY(1.02);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bob {
      animation: none;
    }
  }
</style>
