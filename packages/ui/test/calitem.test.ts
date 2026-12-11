import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CalendarItem } from '../src/index.js';

describe('CalendarItem', () => {
  it('done:true is marked and struck through', () => {
    const { container } = render(CalendarItem, { props: { title: 'Pay rent', kind: 'todo', done: true } });
    const root = container.querySelector('[data-done]');
    expect(root).toBeTruthy();
    expect(container.querySelector('.title.strike')).toBeTruthy();
  });
  it('done:false/undefined has no data-done; null has no checkbox', () => {
    const a = render(CalendarItem, { props: { title: 'A', kind: 'todo', done: false } });
    expect(a.container.querySelector('[data-done]')).toBeNull();
    expect(screen.getByRole('checkbox')).toBeTruthy();
    a.unmount();
    render(CalendarItem, { props: { title: 'B', kind: 'event', done: null } });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
  it('toggle and open callbacks', async () => {
    const ontoggle = vi.fn();
    const onopen = vi.fn();
    render(CalendarItem, { props: { title: 'A', kind: 'todo', done: false, ontoggle, onopen, user: { id: 'u', name: 'Dani' } } });
    await userEvent.click(screen.getByRole('checkbox'));
    expect(ontoggle).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByText('A'));
    expect(onopen).toHaveBeenCalledOnce();
    expect(screen.getByText('Dani')).toBeTruthy();
  });
});
