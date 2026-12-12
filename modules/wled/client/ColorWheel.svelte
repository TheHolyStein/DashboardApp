<script lang="ts">
  import { onDestroy } from 'svelte';
  import { debounce, SLIDER_DEBOUNCE_MS } from './debounce.js';
  import { hexToHs, hsToHex } from './color.js';

  // Hue around the wheel, saturation from the centre out. Pointer or arrow keys (left/right hue, up/down saturation).
  let { color, label, disabled = false, onchange }: { color: string; label: string; disabled?: boolean; onchange: (hex: string) => void } = $props();

  let draft = $state<{ h: number; s: number } | null>(null);
  const hs = $derived(draft ?? hexToHs(color));
  const hex = $derived(hsToHex(hs.h, hs.s));
  const send = debounce((h: number, s: number) => {
    draft = null;
    onchange(hsToHex(h, s));
  }, SLIDER_DEBOUNCE_MS);
  onDestroy(() => send.cancel());

  function set(h: number, s: number): void {
    draft = { h: ((Math.round(h) % 360) + 360) % 360, s: Math.max(0, Math.min(1, s)) };
    send(draft.h, draft.s);
  }

  function fromPointer(e: PointerEvent): void {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    const radius = box.width / 2 || 1;
    // conic-gradient starts at 12 o'clock and runs clockwise
    set((Math.atan2(dx, -dy) * 180) / Math.PI, Math.hypot(dx, dy) / radius);
  }

  function onkeydown(e: KeyboardEvent): void {
    const step = e.shiftKey ? 15 : 5;
    const moves: Record<string, [number, number]> = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    set(hs.h + m[0], hs.s + m[1]);
  }
</script>

<div
  class="wheel"
  class:disabled
  role="slider"
  tabindex={disabled ? -1 : 0}
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={359}
  aria-valuenow={hs.h}
  aria-valuetext={hex}
  aria-disabled={disabled ? 'true' : undefined}
  data-edit
  {onkeydown}
  onpointerdown={(e) => {
    if (disabled) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    fromPointer(e);
  }}
  onpointermove={(e) => {
    if (!disabled && e.buttons === 1) fromPointer(e);
  }}
>
  <span
    class="thumb"
    style:left="{50 + Math.sin((hs.h * Math.PI) / 180) * hs.s * 50}%"
    style:top="{50 - Math.cos((hs.h * Math.PI) / 180) * hs.s * 50}%"
    style:background={hex}
  ></span>
</div>

<style>
  .wheel {
    position: relative;
    width: min(9rem, 100%);
    aspect-ratio: 1;
    border-radius: 50%;
    border: var(--db-border);
    background: radial-gradient(circle closest-side, #fff, transparent), conic-gradient(red, yellow, lime, aqua, blue, magenta, red);
    touch-action: none;
    cursor: crosshair;
  }
  .wheel.disabled { opacity: 0.5; cursor: not-allowed; }
  .wheel:focus-visible { outline: 2px solid var(--db-focus); outline-offset: 3px; }
  .thumb {
    position: absolute;
    width: 1.1rem;
    height: 1.1rem;
    translate: -50% -50%;
    border-radius: 50%;
    border: 2px solid var(--db-surface, #fff);
    box-shadow: 0 0 0 1px var(--db-fg, #000);
    pointer-events: none;
  }
</style>
