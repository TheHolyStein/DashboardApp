<script lang="ts">
  // A background scene: one canvas at `full` and `calm`, one image at `static`.
  import { untrack } from 'svelte';
  import type { BackgroundProps, Mode } from '@dash/contract';
  import type { SceneCreate } from './kit.js';
  import { runScene, type SceneInputs, type SceneRunner } from './runner.js';

  let {
    id,
    images,
    create,
    mode,
    intensity,
    env,
    page,
  }: BackgroundProps & { /** Seed of the scene's randomness, `<theme>/<scene>`. */ id: string; images: Record<Mode, string>; create: SceneCreate } = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let runner: SceneRunner | null = null;
  const inputs = $derived<SceneInputs>({
    mode,
    env: { sunAltitudeDeg: env.sunAltitudeDeg, weather: env.weather, moonPhase: env.moonPhase },
    page,
  });

  $effect(() => {
    const el = canvas;
    if (!el) return;
    runner = untrack(() => runScene(el, id, create, inputs, intensity === 'full'));
    return () => {
      runner?.stop();
      runner = null;
    };
  });
  $effect(() => {
    runner?.setAnimate(intensity === 'full');
  });
  $effect(() => {
    runner?.update(inputs);
  });
</script>

{#if intensity === 'static'}
  <img class="scene" src={images[mode]} alt="" aria-hidden="true" decoding="async" />
{:else}
  <canvas class="scene" bind:this={canvas} aria-hidden="true"></canvas>
{/if}

<style>
  .scene { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; }
</style>
