import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { GoalList, GoalView, Snapshot } from '../manifest.js';
import { loadFixture } from '@dash/module-kit/testing';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
});

const snapshot = loadFixture<Snapshot>(import.meta.dirname + '/..', 'tile');
const goal: GoalView = {
  id: 'g1', title: 'Run', unit: 'km', target: 100, progress: 60, percent: 60, expected: 50, delta: 10, done: false,
  deadline: '2026-12-31', mine: true, start: '2026-12-01', shared: false, entryCount: 1,
  milestones: [{ id: 'm1', label: 'Half', at: 50, reached: true }],
};
const list: GoalList = { date: '2026-12-12', goals: [goal] };

function props(over: Record<string, unknown> = {}) {
  const api = {
    get: vi.fn().mockResolvedValue(list),
    post: vi.fn().mockResolvedValue(list),
    put: vi.fn(),
    patch: vi.fn().mockResolvedValue(list),
    delete: vi.fn().mockResolvedValue(undefined),
  };
  return {
    api,
    props: { data: snapshot, updatedAt: null, stale: false, settings: {}, instanceId: 'i1', level: 'edit', mode: 'day', t: identityT, locale: 'en-US', timeZone: 'UTC', isOwner: true, params: {}, close: vi.fn(), ...over, api },
  };
}

describe('goals client', () => {
  it('tile shows percent and ahead/behind', () => {
    const { props: p } = props();
    const { container } = render(client.Tile, { props: { ...p, size: { w: 3, h: 3 } } as never });
    expect(container.textContent).toContain('64%');
    expect(container.textContent).toContain('Ahead by');
    expect(container.textContent).toContain('Behind by');
    expect(container.textContent).toContain('Done');
    cleanup();
  });

  it('detail logs progress for the owner', async () => {
    const { api, props: p } = props();
    render(client.Detail, { props: p as never });
    await screen.findByText('Half');
    await fireEvent.click(screen.getByText('Log progress'));
    await fireEvent.input(screen.getByLabelText('Amount'), { target: { value: '5' } });
    await fireEvent.click(screen.getByText('Add entry'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/goals/g1/entries', { amount: 5, note: '' }));
    cleanup();
  });

  it('detail creates a goal with a milestone', async () => {
    const { api, props: p } = props();
    render(client.Detail, { props: p as never });
    await screen.findByText('Add goal');
    await fireEvent.click(screen.getByText('Add goal'));
    await fireEvent.input(screen.getByLabelText('Title'), { target: { value: 'Read' } });
    await fireEvent.input(screen.getByLabelText('Target'), { target: { value: '12' } });
    await fireEvent.input(screen.getByLabelText('Deadline'), { target: { value: '2026-12-31' } });
    await fireEvent.click(screen.getByText('Add milestone'));
    await fireEvent.input(screen.getByLabelText('Milestone label'), { target: { value: 'Six' } });
    await fireEvent.input(screen.getByLabelText('Milestone amount'), { target: { value: '6' } });
    await fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/goals', { title: 'Read', unit: '', target: 12, deadline: '2026-12-31', shared: false, milestones: [{ label: 'Six', at: 6 }] }),
    );
    cleanup();
  });

  it('detail deletes a goal only after confirming', async () => {
    const { api, props: p } = props();
    render(client.Detail, { props: p as never });
    await screen.findByText('Delete');
    await fireEvent.click(screen.getByText('Delete'));
    expect(api.delete).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByText('Delete goal?'));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/goals/g1'));
    cleanup();
  });

  it('a non-owner sees the snapshot read-only and makes no requests', () => {
    const { api, props: p } = props({ isOwner: false, level: 'view' });
    const { container } = render(client.Detail, { props: p as never });
    expect(container.textContent).toContain('Run 500 km');
    expect(container.querySelector('[data-edit]')).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
    cleanup();
  });
});
