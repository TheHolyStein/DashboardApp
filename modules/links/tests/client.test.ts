import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import type { DetailProps, SettingsProps, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { MAX_LINKS, type Link, type Settings } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

afterEach(() => cleanup());

const external: Link = { label: 'Docs', url: 'https://example.org/docs', icon: '', newTab: true };
const sameTab: Link = { label: 'Network', url: '/network', icon: 'network', newTab: false };
const quiet: Link = { label: 'Quiet', url: 'https://example.org/quiet', icon: '🏠', newTab: false };

const tileProps = (over: Partial<TileProps<unknown, Settings>> = {}): TileProps<unknown, Settings> => ({
  data: undefined,
  updatedAt: null,
  stale: false,
  settings: { links: [external, sameTab], layout: 'grid' },
  instanceId: 'i1',
  level: 'edit',
  size: { w: 3, h: 2 },
  mode: 'day',
  api: {} as TileProps['api'],
  t: identityT,
  locale: 'en',
  timeZone: 'UTC',
  isOwner: true,
  openDetail: () => undefined,
  ...over,
});

const detailProps = (over: Partial<DetailProps<unknown, Settings>> = {}): DetailProps<unknown, Settings> => ({
  data: undefined,
  updatedAt: null,
  stale: false,
  settings: { links: [external, sameTab, quiet], layout: 'list' },
  instanceId: 'i1',
  level: 'edit',
  mode: 'day',
  api: {} as DetailProps['api'],
  t: identityT,
  locale: 'en',
  timeZone: 'UTC',
  isOwner: true,
  params: {},
  close: () => undefined,
  ...over,
});

const settingsProps = (value: Settings, onChange = vi.fn()): SettingsProps<Settings> => ({
  instanceId: 'i1',
  value,
  onChange,
  api: {} as SettingsProps['api'],
  t: identityT,
  locale: 'en',
  timeZone: 'UTC',
  isOwner: true,
});

const anchors = (el: HTMLElement): HTMLAnchorElement[] => [...el.querySelectorAll<HTMLAnchorElement>('a')];

it('external link has rel noopener noreferrer', () => {
  const { container } = render(client.Tile, { props: tileProps() });
  const [docs, network] = anchors(container);
  expect(docs?.getAttribute('rel')).toBe('noopener noreferrer');
  expect(docs?.getAttribute('target')).toBe('_blank');
  expect(network?.getAttribute('rel')).toBe('noopener noreferrer');
  expect(network?.getAttribute('target')).toBeNull();
});

describe('links', () => {
  it('an external link without newTab stays in the same tab', () => {
    const { container } = render(client.Tile, {
      props: tileProps({ settings: { links: [quiet], layout: 'grid' } }),
    });
    expect(anchors(container)[0]?.getAttribute('target')).toBeNull();
    expect(anchors(container)[0]?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('renders two identical links without a duplicate-key error', () => {
    const { container } = render(client.Tile, {
      props: tileProps({ settings: { links: [quiet, quiet], layout: 'grid' } }),
    });
    expect(anchors(container)).toHaveLength(2);
  });

  it('never renders a link that fails the URL rule, even if settings carry one', () => {
    const bad = { label: 'Bad', url: 'javascript:alert(1)', icon: '', newTab: true };
    const { container } = render(client.Tile, {
      props: tileProps({ settings: { links: [bad, sameTab], layout: 'grid' } }),
    });
    expect(anchors(container)).toHaveLength(1);
    expect(anchors(container)[0]?.getAttribute('href')).toBe('/network');
  });

  it('grid collapses to icons only at 1×1', () => {
    const full = render(client.Tile, { props: tileProps() });
    expect(full.container.querySelector('.label')?.textContent).toBe('Docs');
    expect(anchors(full.container)[0]?.hasAttribute('aria-label')).toBe(false);
    cleanup();

    const tiny = render(client.Tile, { props: tileProps({ size: { w: 1, h: 1 } }) });
    expect(tiny.container.querySelector('.label')).toBeNull();
    expect(anchors(tiny.container)[0]?.getAttribute('aria-label')).toBe('Docs');
    expect(tiny.container.querySelectorAll('.ico')).toHaveLength(2);
  });

  it('tile without links shows the setup hint to the owner in edit mode', () => {
    const owner = render(client.Tile, { props: tileProps({ settings: { links: [], layout: 'grid' } }) });
    expect(owner.container.textContent).toContain('Open settings to add some.');
    cleanup();
    const viewer = render(client.Tile, { props: tileProps({ settings: { links: [], layout: 'grid' }, level: 'view' }) });
    expect(viewer.container.textContent).toContain('No links yet.');
    expect(viewer.container.textContent).not.toContain('Open settings');
  });

  it('detail pane filters by label or address', async () => {
    const { container } = render(client.Detail, { props: detailProps() });
    expect(anchors(container)).toHaveLength(3);
    const search = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search).not.toBeNull();
    await fireEvent.input(search!, { target: { value: 'quiet' } });
    expect(anchors(container).map((a) => a.getAttribute('href'))).toEqual(['https://example.org/quiet']);
    await fireEvent.input(search!, { target: { value: 'nothing-like-this' } });
    expect(anchors(container)).toHaveLength(0);
    expect(container.textContent).toContain('No links match.');
  });

  it('settings move, add and remove rows through onChange', async () => {
    const onChange = vi.fn();
    const value: Settings = { links: [external, sameTab], layout: 'grid' };
    const { container } = render(client.Settings!, { props: settingsProps(value, onChange) });
    const button = (text: string): HTMLButtonElement =>
      [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

    // The first row has no Up button enabled; the second row's Up swaps the two.
    const rows = container.querySelectorAll('li.row');
    expect(rows).toHaveLength(2);
    const ups = [...container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === 'Up');
    await fireEvent.click(ups[1]!);
    expect(onChange).toHaveBeenLastCalledWith({ links: [sameTab, external], layout: 'grid' });

    const removes = [...container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === 'Remove');
    await fireEvent.click(removes[0]!);
    await fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Remove link?')!);
    expect(onChange).toHaveBeenLastCalledWith({ links: [sameTab], layout: 'grid' });

    await fireEvent.click(button('Add link'));
    expect(onChange).toHaveBeenLastCalledWith({
      links: [external, sameTab, { label: '', url: '', icon: '', newTab: false }],
      layout: 'grid',
    });
  });

  it('add is disabled at the 40-link cap', () => {
    const full = Array.from({ length: MAX_LINKS }, (_, i) => ({ label: `L${i}`, url: '/', icon: '', newTab: false }));
    const { container } = render(client.Settings!, { props: settingsProps({ links: full, layout: 'grid' }) });
    const add = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Add link');
    expect(add?.disabled).toBe(true);
  });

  it('settings flag an address that fails the rule', () => {
    const { container } = render(client.Settings!, {
      props: settingsProps({ links: [{ label: 'X', url: 'javascript:void(0)', icon: '', newTab: false }], layout: 'grid' }),
    });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelector('input[aria-invalid="true"]')).not.toBeNull();
  });
});
