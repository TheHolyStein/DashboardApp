<script lang="ts">
  // The weather tile's text: place, range, rain outlook, worst pollen and air quality, or the setup and loading hints.
  import type { TileProps } from '@dash/contract';
  import { bandLabel, forecastOf, formatDate, formatPrecip, formatTemp, levelLabel, pollenLabel, type WeatherData, type WeatherSettings } from './data.js';

  let { tile }: { tile: TileProps<WeatherData, WeatherSettings> } = $props();

  const t = $derived(tile.t);
  const f = $derived(forecastOf(tile.data));
  const show = $derived(tile.settings?.show);
  const worst = $derived(f && show?.pollen !== false ? f.pollen.reduce<{ type: string; level: number } | undefined>((a, p) => (!a || p.level > a.level ? p : a), undefined) : undefined);
</script>

<div class="lines" data-part="weather-lines">
  {#if f}
    <p class="place" data-user>{f.place}</p>
    <p>
      {t('m.weather.high', 'High')} <span data-value>{formatTemp(f.today.maxC, f.units, tile.locale)}</span>
      / {t('m.weather.low', 'Low')} <span data-value>{formatTemp(f.today.minC, f.units, tile.locale)}</span>
      {#if show?.uv !== false && f.today.uvMax !== null}/ {t('m.weather.uv', 'UV')} <span data-value>{Math.round(f.today.uvMax)}</span>{/if}
    </p>
    <p>
      {#if f.nextPrecip}
        {t('m.weather.rainFrom', 'Rain from')} <span data-value>{formatDate(f.nextPrecip.at, tile.locale, tile.timeZone, { timeStyle: 'short' })}</span>
        (<span data-value>{formatPrecip(f.nextPrecip.mm, f.units, tile.locale)}</span>)
      {:else}{t('m.weather.dry', 'No rain in the next 24 h')}{/if}
    </p>
    {#if worst}<p>{t('m.weather.pollen', 'Pollen')}: {pollenLabel(t, worst.type)}, {levelLabel(t, worst.level)}</p>{/if}
    {#if show?.air !== false && f.air}<p>{t('m.weather.aqi', 'Air')}: {bandLabel(t, f.air.band)}</p>{/if}
  {:else if tile.data}
    <p>{tile.level === 'edit' && tile.isOwner ? t('m.weather.setup', 'Open settings to set up') : t('m.weather.notSetUp', 'Not set up yet')}</p>
  {:else}
    <p>{t('m.weather.loading', 'Loading')}</p>
  {/if}
</div>

<style>
  .lines { font-size: 0.85rem; line-height: 1.35; color: var(--db-muted); }
  p { margin: 0; }
  .place { color: var(--db-fg); font-size: 1rem; font-weight: 600; }
</style>
