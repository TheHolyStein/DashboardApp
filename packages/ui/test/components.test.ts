import { createRawSnippet } from 'svelte';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button, Empty, Field, Icon, Pane, Stale, Tile, serial } from '../src/index.js';

const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }));
const input = createRawSnippet(() => ({ render: () => '<input type="text">' }));
const NOW = new Date('2026-11-14T12:00:00Z');

function ctx(map: Record<string, unknown>): { context: Map<string, unknown> } {
  return { context: new Map(Object.entries(map)) };
}

describe('Tile', () => {
  it('stale flag shows stale badge', () => {
    render(Tile, { props: { title: 'Clock', stale: true, children: text('body') } });
    expect(screen.getByText('Stale')).toBeTruthy();
  });

  it('offlineSince shows "Offline since" instead of the stale badge', () => {
    render(Tile, { props: { title: 'Weather', stale: true, offlineSince: '2026-11-14T11:55:00Z', now: NOW, children: text('body') } });
    expect(screen.queryByText('Stale')).toBeNull();
    expect(screen.getByText(/^Offline since /)).toBeTruthy();
  });

  it('shows header, body and freshness footer only with updatedAt', () => {
    const a = render(Tile, { props: { title: 'Clock', updatedAt: '2026-11-14T11:55:00Z', now: NOW, children: text('body') } });
    expect(screen.getByRole('heading', { name: 'Clock' })).toBeTruthy();
    expect(screen.getByText('body')).toBeTruthy();
    expect(screen.getByText('5 min ago')).toBeTruthy();
    a.unmount();
    const { container } = render(Tile, { props: { title: 'Clock', children: text('body') } });
    expect(container.querySelector('footer')).toBeNull();
  });

  it('settings button only when onSettings is provided', async () => {
    const onSettings = vi.fn();
    const a = render(Tile, { props: { title: 'Clock', onSettings, children: text('b') } });
    await userEvent.click(screen.getByRole('button', { name: 'Tile settings' }));
    expect(onSettings).toHaveBeenCalledOnce();
    a.unmount();
    render(Tile, { props: { title: 'Clock', children: text('b') } });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('strings go through the dash:t context', () => {
    const t = (key: string, fallback: string) => `<${key}|${fallback}>`;
    render(Tile, { props: { title: 'Clock', stale: true, children: text('b') }, ...ctx({ 'dash:t': t }) });
    expect(screen.getByText('<stale.label|Stale>')).toBeTruthy();
  });
});

describe('Pane', () => {
  it('opens as a modal dialog labelled by its title', () => {
    render(Pane, { props: { title: 'Details', onClose: () => {}, children: text('x') } });
    const dlg = screen.getByRole('dialog', { name: 'Details' });
    expect(dlg.hasAttribute('open')).toBe(true);
  });

  it('closes on the close button, Escape and backdrop click', async () => {
    const onClose = vi.fn();
    const a = render(Pane, { props: { title: 'D', onClose, children: text('x') } });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    a.unmount();

    const onClose2 = vi.fn();
    const b = render(Pane, { props: { title: 'D', onClose: onClose2, children: text('x') } });
    screen.getByRole('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(onClose2).toHaveBeenCalledTimes(1);
    b.unmount();

    const onClose3 = vi.fn();
    render(Pane, { props: { title: 'D', onClose: onClose3, children: text('x') } });
    await userEvent.click(screen.getByText('x')); // inside: no close
    expect(onClose3).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('dialog')); // the dialog element itself is the backdrop area
    expect(onClose3).toHaveBeenCalledTimes(1);
  });

  it('Escape key closes once, and focus returns to the previously focused element', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const a = render(Pane, { props: { title: 'D', onClose, children: text('x') } });
    screen.getByRole('button', { name: 'Close' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    a.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('is full-screen under 700 px and not above', () => {
    const prev = window.innerWidth;
    try {
      window.innerWidth = 500;
      const a = render(Pane, { props: { title: 'D', onClose: () => {}, children: text('x') } });
      expect(screen.getByRole('dialog').classList.contains('full')).toBe(true);
      a.unmount();
      window.innerWidth = 1200;
      render(Pane, { props: { title: 'D', onClose: () => {}, children: text('x') } });
      expect(screen.getByRole('dialog').classList.contains('full')).toBe(false);
      window.innerWidth = 400;
      window.dispatchEvent(new Event('resize'));
    } finally {
      window.innerWidth = prev;
    }
  });
});

describe('Icon', () => {
  const svg = '<svg data-test="x"></svg>';
  it('renders the svg from the dash:icons context, aria-hidden without a label', () => {
    const { container } = render(Icon, { props: { name: 'clock' }, ...ctx({ 'dash:icons': (n: string) => (n === 'clock' ? svg : undefined) }) });
    expect(container.querySelector('[data-test="x"]')).toBeTruthy();
    expect(container.querySelector('.icon')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows a placeholder without a provider or for an unknown name', () => {
    const a = render(Icon, { props: { name: 'clock' } });
    expect(a.container.querySelector('[data-placeholder]')).toBeTruthy();
    a.unmount();
    const b = render(Icon, { props: { name: 'nope' }, ...ctx({ 'dash:icons': () => undefined }) });
    expect(b.container.querySelector('[data-placeholder]')).toBeTruthy();
  });

  it('draws the shell icons home and more without a provider or when the theme has none; the theme wins when it has one', () => {
    for (const name of ['home', 'more']) {
      const a = render(Icon, { props: { name } });
      expect(a.container.querySelector('[data-placeholder]')).toBeNull();
      expect(a.container.querySelector('svg path, svg circle')).toBeTruthy();
      a.unmount();
      const b = render(Icon, { props: { name }, ...ctx({ 'dash:icons': () => undefined }) });
      expect(b.container.querySelector('[data-placeholder]')).toBeNull();
      expect(b.container.querySelector('svg path, svg circle')).toBeTruthy();
      b.unmount();
    }
    const c = render(Icon, { props: { name: 'home' }, ...ctx({ 'dash:icons': () => svg }) });
    expect(c.container.querySelector('[data-test="x"]')).toBeTruthy();
  });

  it('with a label it is exposed as an image', () => {
    render(Icon, { props: { name: 'clock', label: 'Clock' } });
    expect(screen.getByRole('img', { name: 'Clock' })).toBeTruthy();
  });
});

describe('Button', () => {
  it('passes data-edit and aria attributes, calls onclick, defaults to type=button', async () => {
    const onclick = vi.fn();
    render(Button, { props: { onclick, 'data-edit': '', 'aria-label': 'Save it', children: text('Save') } as never });
    const btn = screen.getByRole('button', { name: 'Save it' });
    expect(btn.hasAttribute('data-edit')).toBe(true);
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.className).toContain('ghost');
    await userEvent.click(btn);
    expect(onclick).toHaveBeenCalledOnce();
  });

  it('variants and disabled', () => {
    render(Button, { props: { variant: 'danger', disabled: true, children: text('Del') } });
    const btn = screen.getByRole<HTMLButtonElement>('button');
    expect(btn.className).toContain('danger');
    expect(btn.disabled).toBe(true);
  });

  it('busy disables the button and sets aria-busy without changing its content; idle has no aria-busy', async () => {
    const onclick = vi.fn();
    const a = render(Button, { props: { busy: true, onclick, children: text('Save') } });
    const btn = screen.getByRole<HTMLButtonElement>('button');
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.textContent).toBe('Save');
    await userEvent.click(btn);
    expect(onclick).not.toHaveBeenCalled();
    a.unmount();
    render(Button, { props: { children: text('Save') } });
    const idle = screen.getByRole<HTMLButtonElement>('button');
    expect(idle.disabled).toBe(false);
    expect(idle.hasAttribute('aria-busy')).toBe(false);
  });
});

describe('serial', () => {
  it('runs calls one after another, each call gets its own result, and a failure does not block the queue', async () => {
    const log: string[] = [];
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fn = serial(async (name: string) => {
      log.push(`start ${name}`);
      if (name === 'a') await gate;
      if (name === 'b') throw new Error('boom');
      log.push(`end ${name}`);
      return name.toUpperCase();
    });
    const a = fn('a');
    const b = fn('b');
    const c = fn('c');
    await Promise.resolve();
    expect(log).toEqual(['start a']);
    release?.();
    expect(await a).toBe('A');
    await expect(b).rejects.toThrow('boom');
    expect(await c).toBe('C');
    expect(log).toEqual(['start a', 'end a', 'start b', 'start c', 'end c']);
  });
});

describe('Field', () => {
  it('binds the label to the control and renders help and an alert for the error', () => {
    render(Field, { props: { label: 'Name', help: 'Your name', error: 'Required', children: input } });
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.getByText('Your name')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Required');
  });

  it('has no alert without an error', () => {
    render(Field, { props: { label: 'Name', children: input } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Empty and Stale', () => {
  it('render their text; Stale defaults through t', () => {
    render(Empty, { props: { text: 'Nothing here' } });
    expect(screen.getByText('Nothing here')).toBeTruthy();
    render(Stale, { props: { text: 'Old' } });
    expect(screen.getByText('Old')).toBeTruthy();
  });
});

describe('theme hooks', () => {
  it('tile and pane carry stable data-part names for theme stylesheets', () => {
    const { container, unmount } = render(Tile, { props: { title: 'Clock', children: text('b') } });
    expect(container.querySelector('article[data-part="tile"] [data-part="tile-title"]')?.textContent?.trim()).toBe('Clock');
    unmount();
    const pane = render(Pane, { props: { title: 'P', onClose: () => undefined, children: text('b') } });
    expect(pane.container.querySelector('dialog[data-part="pane"] [data-part="pane-title"]')?.textContent).toBe('P');
  });

  it('pane closes at once without a theme transition', () => {
    const onClose = vi.fn();
    render(Pane, { props: { title: 'P', onClose, children: text('b') } });
    screen.getByRole('button', { name: 'Close' }).click();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('pane plays the theme closing animation, then closes once', async () => {
    document.documentElement.style.setProperty('--pane-ms', '60ms');
    try {
      const onClose = vi.fn();
      const { container } = render(Pane, { props: { title: 'P', onClose, children: text('b') } });
      const close = screen.getByRole('button', { name: 'Close' });
      close.click();
      close.click();
      expect(onClose).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(container.querySelector('dialog')?.classList.contains('closing')).toBe(true), { interval: 2 });
      await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    } finally {
      document.documentElement.style.removeProperty('--pane-ms');
    }
  });
});

describe('scrollFocus', () => {
  it('makes an overflowing box a labelled, focusable region and undoes it when it fits', async () => {
    const { scrollFocus } = await import('../src/scroll-focus.js');
    const el = document.createElement('div');
    let overflow = true;
    Object.defineProperty(el, 'scrollHeight', { get: () => (overflow ? 100 : 40) });
    Object.defineProperty(el, 'clientHeight', { get: () => 40 });
    const action = scrollFocus(el, 'Things');
    expect(el.tabIndex).toBe(0);
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-label')).toBe('Things');
    action.update('Other');
    expect(el.getAttribute('aria-label')).toBe('Other');
    overflow = false;
    action.update('Other');
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(el.hasAttribute('role')).toBe(false);
    action.destroy();
  });
});
