<script lang="ts">
  // Shared by the tile and the detail pane. In-app paths open in the same tab; external links open in a new tab only
  // when the link asks for it. Every link carries rel="noopener noreferrer". Links that fail the URL rule are not rendered.
  import { Icon } from '@dash/ui';
  import { isAllowedUrl, isIconKey, type Link } from '../manifest.js';

  let {
    links,
    layout,
    iconsOnly = false,
    large = false,
  }: { links: Link[]; layout: 'grid' | 'list'; iconsOnly?: boolean; large?: boolean } = $props();

  const iconSize = $derived(large ? 32 : 24);
</script>

<ul class="links {layout}" class:large data-layout={layout}>
  {#each links as link (`${link.url}\n${link.label}`)}
    {#if isAllowedUrl(link.url)}
      {@const external = !link.url.startsWith('/')}
      <li>
        <a
          href={link.url}
          rel="noopener noreferrer"
          target={external && link.newTab ? '_blank' : undefined}
          aria-label={iconsOnly ? link.label : undefined}
          title={link.label}
        >
          <span class="ico">
            {#if link.icon === ''}
              <Icon name="link" size={iconSize} />
            {:else if isIconKey(link.icon)}
              <Icon name={link.icon} size={iconSize} />
            {:else}
              <span class="emoji" aria-hidden="true" style:font-size="{iconSize}px"><span data-user>{link.icon}</span></span>
            {/if}
          </span>
          {#if !iconsOnly}
            <span class="label"><span data-user>{link.label}</span></span>
          {/if}
        </a>
      </li>
    {/if}
  {/each}
</ul>

<style>
  .links {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
  }
  .links.large {
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
  }
  .links.list {
    grid-template-columns: 1fr;
  }
  a {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    height: 100%;
    padding: 0.5rem;
    border-radius: var(--db-radius, 8px);
    color: var(--db-fg, inherit);
    text-decoration: none;
  }
  .links.grid a {
    flex-direction: column;
    justify-content: center;
    text-align: center;
  }
  a:hover .label {
    text-decoration: underline;
  }
  a:focus-visible {
    outline: 2px solid var(--db-focus, #1d4ed8);
    outline-offset: 2px;
  }
  .label {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .emoji {
    line-height: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    a {
      transition: none;
    }
  }
</style>
