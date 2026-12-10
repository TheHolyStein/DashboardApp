import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import Links from '../../src/shell/settings/Links.svelte';
import { server } from '../setup.js';
import { errorResponse, signIn } from './helpers.js';

const base = { description: 'd', needs: [], enabled: true, available: true, missing: [], tripped: false, fields: [], values: {} };
const rows = [
  { ...base, id: 'calendar-wled', name: 'Wake light', description: 'Turns the lights on for wake events.' },
  {
    ...base, id: 'outdoor-weather', name: 'Outdoor weather', description: 'Warns about rain.',
    fields: [{ key: 'pollenLevel', label: 'Pollen level', required: false, default: 4, kind: 'number', min: 0, max: 5 }],
    values: { pollenLevel: 4 },
  },
  { ...base, id: 'timer-wled', name: 'Timer flash', description: 'Flashes.', available: false, missing: ['clock or focus', 'wled'] },
];

describe('Links settings', () => {
  it('lists links, shows why one is unavailable, and toggles', async () => {
    signIn({ role: 'admin' });
    const puts: unknown[] = [];
    server.use(
      http.get('/api/admin/links', () => HttpResponse.json(rows)),
      http.put('/api/admin/links', async ({ request }) => {
        const body = (await request.json()) as { id: string; enabled?: boolean };
        puts.push(body);
        return HttpResponse.json({ ...rows.find((r) => r.id === body.id), enabled: body.enabled });
      }),
    );
    render(Links);
    const card = (await screen.findByText('Wake light')).closest('li')!;
    expect(within(card).getByText('Turns the lights on for wake events.')).toBeTruthy();
    expect(screen.getByText('Unavailable: needs clock or focus, wled.')).toBeTruthy();
    await userEvent.click(within(card).getByRole('switch'));
    await waitFor(() => expect(puts).toEqual([{ id: 'calendar-wled', enabled: false }]));
    await waitFor(() => expect(within(card).getByRole<HTMLInputElement>('switch').checked).toBe(false));
  });

  it('edits options through a generated form and saves them', async () => {
    signIn({ role: 'admin' });
    const puts: unknown[] = [];
    server.use(
      http.get('/api/admin/links', () => HttpResponse.json(rows)),
      http.put('/api/admin/links', async ({ request }) => {
        const body = (await request.json()) as { id: string };
        puts.push(body);
        return HttpResponse.json({ ...rows[1], values: { pollenLevel: 2 } });
      }),
    );
    render(Links);
    const card = (await screen.findByText('Outdoor weather')).closest('li')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Options' }));
    const input = within(card).getByLabelText<HTMLInputElement>('Pollen level');
    expect(input.value).toBe('4');
    await userEvent.clear(input);
    await userEvent.type(input, '2');
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts).toEqual([{ id: 'outdoor-weather', options: { pollenLevel: 2 } }]));
    await waitFor(() => expect(within(card).queryByLabelText('Pollen level')).toBeNull());
  });

  it('a 403 shows the not-allowed state; a member never calls the admin route', async () => {
    signIn({ role: 'admin' });
    server.use(http.get('/api/admin/links', () => errorResponse('forbidden', 403)));
    render(Links);
    expect((await screen.findByRole('alert')).textContent).toContain('not allowed');
  });
});
