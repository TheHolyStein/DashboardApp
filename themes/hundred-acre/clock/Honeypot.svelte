<script lang="ts">
  // An ink-drawn pot of honey; the paper label on its belly carries the time under the word HUNNY.
  import type { ClockFaceProps } from '@dash/contract';
  import { wallClock } from '@dash/ui/theme-tiles';
  import { wobble } from './pen.js';

  let { now, mode, showSeconds, hour12, timeZone, label }: ClockFaceProps = $props();

  const wall = $derived(wallClock(now, timeZone));
  const hour = $derived(hour12 ? wall.h % 12 || 12 : wall.h);
  const digits = $derived(`${hour12 ? hour : String(hour).padStart(2, '0')}:${String(wall.m).padStart(2, '0')}`);
  const secs = $derived(`:${String(wall.s).padStart(2, '0')}`);

  const BODY: Array<[number, number]> = [[31, 40], [18, 50], [11, 70], [14, 94], [28, 112], [60, 118], [92, 112], [106, 94], [109, 70], [102, 50], [89, 40]];
  const body = wobble(BODY, 'honeypot/body', 0.4, true);
  const bodyEcho = wobble(BODY.map(([x, y]): [number, number] => [x + 1.2, y + 1]), 'honeypot/echo', 0.5);
  const rim = wobble([[27, 41], [60, 35], [93, 41], [91, 47], [60, 43], [29, 47]], 'honeypot/rim', 0.5, true, false);
  const lid = wobble([[26, 41], [60, 36], [94, 41]], 'honeypot/lid', 0.6);
  const drip = 'M44 46C44 53 45 58 47.5 58.5C50 59 50.5 53 49.6 46M78 46C78 51 79 54 80.8 54C82.6 54 83 50 82.5 46';
  const label_ = wobble([[24, 66], [98, 63], [99, 106], [25, 109]], 'honeypot/label', 0.8, true, false);
  const labelRule = wobble([[30, 78], [92, 77]], 'honeypot/rule', 0.5);
  const shade = wobble([[96, 56], [101, 72], [100, 94], [92, 108]], 'honeypot/shade', 0.5);
</script>

<div class="pot" data-mode={mode}>
  <svg viewBox="0 0 120 130" role="img" aria-label={`${label ? `${label}, ` : ''}${wall.text(hour12)}`}>
    <g class="shadow"><ellipse cx="60" cy="121" rx="42" ry="4" /></g>
    <path class="honey" d={body} />
    <path class="ink" d={body} />
    <path class="ink echo" d={bodyEcho} />
    <path class="shade" d={shade} />
    <path class="honey rimwash" d={rim} />
    <path class="ink" d={rim} />
    <path class="ink thin" d={lid} />
    <path class="drip" d={drip} />
    <path class="paper" d={label_} />
    <path class="ink" d={label_} />
    <text class="word" x="61" y="76" text-anchor="middle">HUNNY</text>
    <path class="ink thin" d={labelRule} />
    <text class="time" class:small={showSeconds} x="61" y="101" text-anchor="middle" data-time>{digits}{#if showSeconds}<tspan class="secs">{secs}</tspan>{/if}</text>
    <g class="bee" aria-hidden="true">
      <path class="trail" d="M70 22C74 14 78 24 82 18" />
      <ellipse class="honey" cx="89" cy="19" rx="4.6" ry="3.2" />
      <ellipse class="wing" cx="87.5" cy="14.6" rx="2.2" ry="2.8" transform="rotate(-20 87.5 14.6)" />
      <ellipse class="wing" cx="91" cy="14.8" rx="2.2" ry="2.8" transform="rotate(20 91 14.8)" />
      <path class="stripe" d="M88 16.6v5M90.6 16.7v4.8" />
    </g>
  </svg>
  {#if label}<span class="tag">{label}</span>{/if}
</div>

<style>
  .pot { display: flex; flex-direction: column; align-items: center; width: 100%; height: 100%; min-height: 0; }
  svg { flex: 1; width: 100%; min-height: 0; overflow: visible; }
  .ink { fill: none; stroke: var(--db-fg); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .ink.thin { stroke-width: 0.9; }
  .echo { opacity: 0.4; stroke-width: 0.8; }
  .honey { fill: #e3a640; opacity: 0.88; }
  [data-mode='night'] .honey { fill: #d08f2a; }
  .rimwash { opacity: 0.6; }
  .shade { fill: none; stroke: var(--db-fg); stroke-width: 0.7; opacity: 0.35; stroke-dasharray: 1.5 2; }
  .drip { fill: #e3a640; stroke: var(--db-fg); stroke-width: 1; stroke-linecap: round; opacity: 0.9; }
  .paper { fill: var(--db-surface); }
  .shadow ellipse { fill: var(--db-fg); opacity: 0.12; }
  text { fill: var(--db-fg); font-family: var(--db-font-display); }
  .word { font-size: 9px; letter-spacing: 0.22em; }
  .time { font-size: 26px; font-variant-numeric: tabular-nums; }
  .time.small { font-size: 19px; }
  .secs { font-size: 0.7em; fill: var(--db-muted); }
  .wing { fill: var(--db-surface); stroke: var(--db-fg); stroke-width: 0.5; opacity: 0.9; }
  .stripe { stroke: var(--db-fg); stroke-width: 1.1; fill: none; }
  .trail { fill: none; stroke: var(--db-muted); stroke-width: 0.6; stroke-dasharray: 0.8 2; stroke-linecap: round; }
  .tag { color: var(--db-muted); font-size: 0.8rem; }
</style>
