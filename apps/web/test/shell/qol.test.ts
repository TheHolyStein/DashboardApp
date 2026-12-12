import '../fixtures/dialog.js';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pages } from '../../src/lib/pages.svelte.js';
import { catalogUi } from '../../src/lib/ui-state.svelte.js';
import { editRegistry } from '../fixtures/editRegistry.js';
import QolShell from '../fixtures/QolShell.svelte';
import { server } from '../setup.js';
import { signIn } from './helpers.js';
import { inst, page, type PageT } from './pageFixtures.js';

const a = inst('c1', { moduleId: 'clock', mobileOrder: 0 });
const b = inst('f1', { moduleId: 'feeds', mobileOrder: 1, layout: { x: 3, y: 0, w: 3, h: 2 } });

let getCount = 0;
async function open(pgs: PageT[] = [page('p1', [a, b])], userId = 'u1') {
  signIn({ id: userId, grants: { clock: 'edit', feeds: 'edit' } });
  server.use(
    http.get('/api/pages', () => {
      getCount++;
      return HttpResponse.json(pgs);
    }),
  );
  await pages.load();
  getCount = 0;
  render(QolShell, { props: { modules: editRegistry() } });
}

beforeEach(() => {
  pages.clear();
  localStorage.clear();
  history.replaceState(null, '', '/');
  catalogUi.open = false;
});
afterEach(() => pages.clear());

describe('empty page', () => {
  it('owner gets an Add module button that enters edit mode and opens the catalog', async () => {
    await open([page('p1', [])]);
    await userEvent.click(await screen.findByRole('button', { name: 'Add module' }));
    expect(pages.editing).toBe(true);
    expect(catalogUi.open).toBe(true);
  });

  it('a user who cannot edit only sees the text', async () => {
    await open([page('p1', [], { ownerId: 'someone-else' })]);
    expect(await screen.findByText('This page is empty.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add module' })).toBeNull();
  });
});

describe('edit bar', () => {
  it('shows a visible Edit label and a one-time hint', async () => {
    await open();
    const btn = await screen.findByRole('button', { name: 'Edit page' });
    expect(btn.textContent).toContain('Edit');
    await userEvent.click(btn);
    expect(document.querySelector('[data-edit-hint]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(document.querySelector('[data-edit-hint]')).toBeNull();
    expect(localStorage.getItem('dash:edit-hint')).toBe('1');
  });

  it('revert is disabled until something changed, then restores the snapshot and saves it', async () => {
    const puts: { items: { id: string; mobileOrder: number }[] }[] = [];
    server.use(
      http.put('/api/pages/:id/layout', async ({ request }) => {
        puts.push((await request.json()) as never);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit page' }));
    const revert = screen.getByRole('button', { name: 'Revert' });
    expect((revert as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getAllByRole('button', { name: /^Move .* down$/ })[0]!);
    await waitFor(() => expect((revert as HTMLButtonElement).disabled).toBe(false));
    expect(pages.current?.instances.find((i) => i.id === 'c1')?.mobileOrder).toBe(1);
    await userEvent.click(revert);
    expect(pages.current?.instances.find((i) => i.id === 'c1')?.mobileOrder).toBe(0);
    await waitFor(() => expect((revert as HTMLButtonElement).disabled).toBe(true));
    await waitFor(() => expect(puts.length).toBeGreaterThan(0), { timeout: 2000 });
    const last = puts[puts.length - 1]!;
    expect(last.items.find((i) => i.id === 'c1')?.mobileOrder).toBe(0);
  });
});

describe('mobile stack', () => {
  it('has move up/down only in edit mode, with ends disabled', async () => {
    await open();
    await screen.findByRole('button', { name: 'Edit page' });
    expect(screen.queryAllByRole('button', { name: /^Move / })).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Edit page' }));
    const ups = screen.getAllByRole<HTMLButtonElement>('button', { name: /^Move .* up$/ });
    expect(ups[0]!.disabled).toBe(true);
    await userEvent.click(ups[1]!);
    expect(pages.current?.instances.find((i) => i.id === 'f1')?.mobileOrder).toBe(0);
    expect(pages.current?.instances.find((i) => i.id === 'c1')?.mobileOrder).toBe(1);
  });

  it('pull past the threshold reloads the pages', async () => {
    await open();
    const stack = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.stack');
      if (!el) throw new Error('no stack');
      return el;
    });
    await fireEvent.touchStart(stack, { touches: [{ clientY: 10 }] });
    await fireEvent.touchMove(stack, { touches: [{ clientY: 100 }] });
    expect(document.querySelector('[data-pull-indicator]')).not.toBeNull();
    await fireEvent.touchEnd(stack);
    await waitFor(() => expect(getCount).toBe(1));
  });

  it('a short pull does nothing', async () => {
    await open();
    const stack = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.stack');
      if (!el) throw new Error('no stack');
      return el;
    });
    await fireEvent.touchStart(stack, { touches: [{ clientY: 10 }] });
    await fireEvent.touchMove(stack, { touches: [{ clientY: 40 }] });
    await fireEvent.touchEnd(stack);
    expect(getCount).toBe(0);
  });
});

describe('shortcuts', () => {
  it('e toggles edit mode, ignored in inputs and with modifiers', async () => {
    await open();
    await screen.findByRole('button', { name: 'Edit page' });
    await fireEvent.keyDown(document.body, { key: 'e', ctrlKey: true });
    expect(pages.editing).toBe(false);
    await fireEvent.keyDown(document.body, { key: 'e' });
    expect(pages.editing).toBe(true);
    const input = document.createElement('input');
    document.body.append(input);
    await fireEvent.keyDown(input, { key: 'e' });
    expect(pages.editing).toBe(true);
    input.remove();
    await fireEvent.keyDown(document.body, { key: 'e' });
    expect(pages.editing).toBe(false);
  });

  it('e does nothing on a page the user cannot edit', async () => {
    await open([page('p1', [a], { ownerId: 'other' })]);
    await fireEvent.keyDown(document.body, { key: 'e' });
    expect(pages.editing).toBe(false);
  });

  it('[ and ] switch pages', async () => {
    await open([page('p1', [a]), page('p2', [b], { order: 1 })]);
    await fireEvent.keyDown(document.body, { key: ']' });
    expect(pages.currentId).toBe('p2');
    await fireEvent.keyDown(document.body, { key: '[' });
    expect(pages.currentId).toBe('p1');
  });

  it('? opens the help dialog, Escape closes it and focus returns', async () => {
    await open();
    const outside = screen.getByTestId('outside');
    outside.focus();
    await fireEvent.keyDown(outside, { key: '?' });
    const dlg = await screen.findByRole('dialog', { name: 'Keyboard shortcuts', hidden: true });
    expect(dlg).toBeTruthy();
    await fireEvent.keyDown(dlg, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { hidden: true })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(outside));
  });
});
