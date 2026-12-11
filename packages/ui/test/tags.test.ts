import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TagChip, TagPicker } from '../src/index.js';

const tags = [
  { id: 'a', name: 'Quick', color: '#0369a1' },
  { id: 'b', name: 'Veg', color: '#15803d' },
];

describe('TagChip', () => {
  it('is a pressed-state button when clickable', async () => {
    const onclick = vi.fn();
    render(TagChip, { props: { name: 'Quick', color: '#0369a1', selected: true, onclick } });
    const b = screen.getByRole('button', { name: 'Quick' });
    expect(b.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(b);
    expect(onclick).toHaveBeenCalledOnce();
  });
});

describe('TagPicker', () => {
  it('filter mode toggles ids on and off', async () => {
    const onchange = vi.fn();
    const { rerender } = render(TagPicker, { props: { tags, selected: ['a'], mode: 'filter', onchange } });
    await userEvent.click(screen.getByRole('button', { name: 'Veg' }));
    expect(onchange).toHaveBeenLastCalledWith(['a', 'b']);
    await userEvent.click(screen.getByRole('button', { name: 'Quick' }));
    expect(onchange).toHaveBeenLastCalledWith([]);
    await rerender({ selected: ['a', 'b'] });
    await userEvent.click(screen.getByRole('button', { name: 'Veg' }));
    expect(onchange).toHaveBeenLastCalledWith(['a']);
  });

  it('oncreate fires on Enter with the new name and clears the field', async () => {
    const oncreate = vi.fn();
    render(TagPicker, { props: { tags, selected: [], mode: 'pick', onchange: () => {}, oncreate } });
    const field = screen.getByRole<HTMLInputElement>('textbox');
    await userEvent.type(field, '  Dessert {Enter}');
    expect(oncreate).toHaveBeenCalledOnce();
    expect(oncreate).toHaveBeenCalledWith('Dessert');
    expect(field.value).toBe('');
  });

  it('no create field without oncreate', () => {
    render(TagPicker, { props: { tags, selected: [], mode: 'filter', onchange: () => {} } });
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
