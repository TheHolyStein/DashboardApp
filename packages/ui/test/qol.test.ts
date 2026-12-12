import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, ConfirmButton, InlineError, formatDateTime } from '../src/index.js';

afterEach(() => vi.useRealTimers());

describe('Button size', () => {
  it('adds the size class, md by default', () => {
    render(Button, { props: { 'aria-label': 'x', size: 'icon' } });
    expect(screen.getByLabelText('x').classList.contains('icon')).toBe(true);
    render(Button, { props: { 'aria-label': 'y' } });
    expect(screen.getByLabelText('y').classList.contains('md')).toBe(true);
  });
});

describe('ConfirmButton', () => {
  it('needs two steps and focuses confirm', async () => {
    const onconfirm = vi.fn();
    const user = userEvent.setup();
    render(ConfirmButton, { props: { label: 'Delete', onconfirm } });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onconfirm).not.toHaveBeenCalled();
    const sure = screen.getByRole('button', { name: 'Sure?' });
    expect(document.activeElement).toBe(sure);
    await user.click(sure);
    expect(onconfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('cancel and Escape revert', async () => {
    const onconfirm = vi.fn();
    const user = userEvent.setup();
    render(ConfirmButton, { props: { label: 'Delete', onconfirm } });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(onconfirm).not.toHaveBeenCalled();
  });

  it('puts data-* markers on every button and confirms an icon start at sm size', async () => {
    const user = userEvent.setup();
    render(ConfirmButton, { props: { label: '×', ariaLabel: 'Remove', size: 'icon', 'data-edit': true, onconfirm: vi.fn() } });
    const start = screen.getByRole('button', { name: 'Remove' });
    expect(start.hasAttribute('data-edit')).toBe(true);
    await user.click(start);
    for (const name of ['Sure?', 'Cancel']) {
      const b = screen.getByRole('button', { name });
      expect(b.hasAttribute('data-edit')).toBe(true);
      expect(b.classList.contains('sm')).toBe(true);
    }
  });

  it('reverts after 4 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(ConfirmButton, { props: { label: 'Delete', onconfirm: vi.fn() } });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('button', { name: 'Sure?' })).toBeTruthy();
    await vi.advanceTimersByTimeAsync(4100);
    expect(screen.queryByRole('button', { name: 'Sure?' })).toBeNull();
  });

  it('is busy while the promise is pending', async () => {
    let done!: () => void;
    const onconfirm = vi.fn(() => new Promise<void>((r) => (done = r)));
    const user = userEvent.setup();
    render(ConfirmButton, { props: { label: 'Delete', onconfirm } });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Sure?' }));
    expect(screen.getByRole('button', { name: 'Sure?' }).getAttribute('aria-busy')).toBe('true');
    done();
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeTruthy();
  });
});

describe('InlineError', () => {
  it('is an alert with optional retry', async () => {
    const onretry = vi.fn();
    const user = userEvent.setup();
    const a = render(InlineError, { props: { message: 'Nope' } });
    expect(screen.getByRole('alert').textContent).toContain('Nope');
    expect(screen.queryByRole('button')).toBeNull();
    a.unmount();
    render(InlineError, { props: { message: 'Nope', onretry } });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onretry).toHaveBeenCalledTimes(1);
  });
});

describe('formatDateTime', () => {
  const at = '2026-11-14T23:30:00Z';
  it('respects the time zone and style', () => {
    expect(formatDateTime(at, { timeZone: 'UTC', locale: 'en-GB', style: 'time' })).toBe('23:30');
    expect(formatDateTime(at, { timeZone: 'Europe/Berlin', locale: 'en-GB', style: 'time' })).toBe('00:30');
    expect(formatDateTime(Date.parse(at), { timeZone: 'Europe/Berlin', locale: 'en-GB', style: 'weekday' })).toBe('Sunday');
    expect(formatDateTime(new Date(at), { timeZone: 'UTC', locale: 'en-GB', style: 'dateLong' })).toBe('14 November 2026');
    expect(formatDateTime(at, { timeZone: 'UTC', locale: 'en-GB', style: 'weekdayDate' })).toContain('Sat');
    expect(formatDateTime(at, { timeZone: 'UTC', locale: 'en-GB', style: 'datetime' })).toContain('23:30');
    expect(formatDateTime(at, { timeZone: 'UTC', locale: 'en-GB', style: 'date' })).toContain('2026');
  });
  it('returns empty for invalid input', () => {
    expect(formatDateTime('nope', { timeZone: 'UTC', style: 'date' })).toBe('');
  });
});
