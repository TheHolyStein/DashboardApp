import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RangePicker, resolveRange, validateCustomRange } from '../src/index.js';

describe('resolveRange', () => {
  it('thisWeek in Asia/Kolkata, Monday start', () => {
    expect(resolveRange('thisWeek', new Date('2026-12-16T20:00:00Z'), 'Asia/Kolkata', 1)).toEqual({
      from: '2026-12-13T18:30:00.000Z',
      to: '2026-12-20T18:30:00.000Z',
      fromDate: '2026-12-14',
      toDate: '2026-12-20',
      valid: true,
    });
  });
  it('today uses the local date, not the UTC date', () => {
    const r = resolveRange('today', new Date('2026-12-13T19:00:00Z'), 'Asia/Kolkata', 1);
    expect(r.fromDate).toBe('2026-12-14');
    expect(r.toDate).toBe('2026-12-14');
    expect(r.from).toBe('2026-12-13T18:30:00.000Z');
    expect(r.to).toBe('2026-12-14T18:30:00.000Z');
  });
  it('Sunday week start', () => {
    const r = resolveRange('thisWeek', new Date('2026-12-16T12:00:00Z'), 'UTC', 0);
    expect([r.fromDate, r.toDate]).toEqual(['2026-12-13', '2026-12-19']);
  });
  it('Sunday belongs to the Monday-start week that began six days earlier', () => {
    const r = resolveRange('thisWeek', new Date('2026-12-20T12:00:00Z'), 'UTC', 1);
    expect([r.fromDate, r.toDate]).toEqual(['2026-12-14', '2026-12-20']);
  });
  it('nextWeek and thisMonth', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    const n = resolveRange('nextWeek', now, 'UTC', 1);
    expect([n.fromDate, n.toDate]).toEqual(['2026-12-21', '2026-12-27']);
    const m = resolveRange('thisMonth', now, 'UTC', 1);
    expect([m.fromDate, m.toDate, m.to]).toEqual(['2026-12-01', '2026-12-31', '2027-01-01T00:00:00.000Z']);
  });
  it('custom is inclusive of its last day', () => {
    const r = resolveRange('custom', new Date('2026-12-16T12:00:00Z'), 'Europe/Berlin', 1, { from: '2026-03-28', to: '2026-03-30' });
    expect(r.from).toBe('2026-03-27T23:00:00.000Z');
    expect(r.to).toBe('2026-03-30T22:00:00.000Z'); // DST began on the 29th
  });
});

describe('invalid custom ranges', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  it('are marked invalid and fall back to this week', () => {
    const week = resolveRange('thisWeek', now, 'UTC', 1);
    for (const custom of [{ from: '2026-12-10', to: '2026-12-01' }, { from: 'nope', to: '2026-12-01' }, { from: '2026-01-01', to: '2027-06-01' }, undefined]) {
      const r = resolveRange('custom', now, 'UTC', 1, custom);
      expect(r.valid).toBe(false);
      expect([r.from, r.to]).toEqual([week.from, week.to]);
    }
  });
  it('valid ranges are marked valid, presets always are', () => {
    expect(resolveRange('custom', now, 'UTC', 1, { from: '2026-12-01', to: '2026-12-01' }).valid).toBe(true);
    expect(resolveRange('today', now, 'UTC', 1).valid).toBe(true);
  });
  it('validateCustomRange accepts a year and rejects more', () => {
    expect(validateCustomRange({ from: '2026-01-01', to: '2026-12-31' })).toBe(true);
    expect(validateCustomRange({ from: '2026-01-01', to: '2027-02-01' })).toBe(false);
    expect(validateCustomRange({ from: '2026-02-30', to: '2026-03-01' })).toBe(false);
  });
});

describe('RangePicker', () => {
  it('shows an inline error and does not emit when the end is before the start', async () => {
    const onchange = vi.fn();
    const { container } = render(RangePicker, { props: { value: 'custom', custom: { from: '2026-12-05', to: '2026-12-06' }, onchange } });
    expect(screen.queryByRole('alert')).toBeNull();
    const to = container.querySelector('input[data-to]') as HTMLInputElement;
    await userEvent.clear(to);
    await userEvent.type(to, '2026-12-01');
    expect(screen.getByRole('alert').textContent).toBe('End must be on or after start');
    expect(onchange).not.toHaveBeenCalledWith('custom', { from: '2026-12-05', to: '2026-12-01' });
    expect(to.getAttribute('aria-invalid')).toBe('true');
  });
  it('emits the chosen preset', async () => {
    const onchange = vi.fn();
    render(RangePicker, { props: { value: 'today', onchange } });
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(onchange).toHaveBeenCalledWith('nextWeek', undefined);
  });
  it('custom shows date fields and emits them', async () => {
    const onchange = vi.fn();
    const { container } = render(RangePicker, { props: { value: 'custom', custom: { from: '2026-12-01', to: '2026-12-02' }, onchange } });
    const to = container.querySelector('input[data-to]') as HTMLInputElement;
    expect(to.value).toBe('2026-12-02');
    await userEvent.clear(to);
    await userEvent.type(to, '2026-12-05');
    expect(onchange).toHaveBeenLastCalledWith('custom', { from: '2026-12-01', to: '2026-12-05' });
  });
});
