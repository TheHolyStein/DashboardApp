<script lang="ts">
  // A progress ring with the readout in its centre. The readout is visible text; the ring itself is an image
  // whose aria-label carries the same value. `fraction` is the share of the phase still to run, 0..1.
  let { fraction, label, text }: { fraction: number; label: string; text: string } = $props();

  const RADIUS = 45;
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
</script>

<div class="ring">
  <svg viewBox="0 0 100 100" role="img" aria-label={label}>
    <circle class="track" cx="50" cy="50" r={RADIUS} fill="none" stroke-width="8" />
    <circle
      class="bar"
      cx="50"
      cy="50"
      r={RADIUS}
      fill="none"
      stroke-width="8"
      stroke-linecap="round"
      stroke-dasharray={CIRCUMFERENCE}
      stroke-dashoffset={CIRCUMFERENCE * (1 - fraction)}
      transform="rotate(-90 50 50)"
    />
  </svg>
  <span class="readout" data-value>{text}</span>
</div>

<style>
  .ring {
    position: relative;
    width: 100%;
    max-width: 11rem;
    aspect-ratio: 1;
    display: grid;
    place-items: center;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .track {
    stroke: var(--db-muted, #9aa3b2);
    opacity: 0.35;
  }
  .bar {
    stroke: var(--db-accent, #1d4ed8);
    transition: stroke-dashoffset 900ms linear;
  }
  .readout {
    font-family: var(--db-font-display, inherit);
    font-size: clamp(1rem, 22cqw, 2.25rem);
    font-variant-numeric: tabular-nums;
    color: var(--db-fg);
  }
  @media (prefers-reduced-motion: reduce) {
    .bar {
      transition: none;
    }
  }
</style>
