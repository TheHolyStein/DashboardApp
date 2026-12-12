import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChecklistRow } from '../src/index.js';

describe('ChecklistRow', () => {
  it('Space on the box toggles once and does not open', async () => {
    const ontoggle = vi.fn();
    const onopen = vi.fn();
    render(ChecklistRow, { props: { checked: false, label: 'Milk', ontoggle, onopen } });
    screen.getByRole('checkbox', { name: 'Milk' }).focus();
    await userEvent.keyboard(' ');
    expect(ontoggle).toHaveBeenCalledOnce();
    expect(onopen).not.toHaveBeenCalled();
  });

  it('clicking the label area opens, not toggles', async () => {
    const ontoggle = vi.fn();
    const onopen = vi.fn();
    render(ChecklistRow, { props: { checked: false, label: 'Milk', ontoggle, onopen } });
    await userEvent.click(screen.getByText('Milk'));
    expect(onopen).toHaveBeenCalledOnce();
    expect(ontoggle).not.toHaveBeenCalled();
  });

  it('renders progress and meta, reflects checked and disabled', () => {
    render(ChecklistRow, { props: { checked: true, label: 'Plan', meta: 'Fri', disabled: true, progress: { done: 2, total: 5 }, ontoggle: () => {} } });
    expect(screen.getByText('2/5')).toBeTruthy();
    expect(screen.getByText('Fri')).toBeTruthy();
    const box = screen.getByRole<HTMLInputElement>('checkbox');
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
  });
});
