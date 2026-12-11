import { describe, expect, it } from 'vitest';
import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { addPlan, addRecipe, setup } from './helpers.js';

runServerContractSuite(server, { moduleDir: import.meta.dirname + '/..' });

describe('tile snapshot', () => {
  it('pushes the household-local meals of today to every user', async () => {
    const { router, host } = await setup();
    const r = await addRecipe(router, { title: 'Dal' });
    // 2026-12-11T09:00Z is 14:30 on 2026-12-11 in Asia/Kolkata (the first admin).
    await addPlan(router, { recipeId: r.id, date: '2026-12-11', slot: 'dinner' });
    await addPlan(router, { recipeId: r.id, date: '2026-12-12', slot: 'lunch' });
    const last = host.pushed.at(-1);
    expect(last).toEqual({ instanceId: null, data: { today: [{ slot: 'dinner', title: 'Dal', recipeId: r.id }] } });
  });
});
