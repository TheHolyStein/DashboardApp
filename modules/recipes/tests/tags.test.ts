import { describe, expect, it } from 'vitest';
import { as, addRecipe, setup } from './helpers.js';

describe('tags', () => {
  it('creates, lists, renames, deletes', async () => {
    const { router } = await setup();
    const t = (await router.call('POST', '/tags', { ...as(), body: { name: 'Easy', colour: '#aabbcc' } })).body as { id: string };
    expect((await router.call('GET', '/tags', as('u2', 'view'))).body).toEqual([{ id: t.id, name: 'Easy', colour: '#aabbcc' }]);
    expect((await router.call('PATCH', `/tags/${t.id}`, { ...as(), body: { name: 'Simple' } })).body).toMatchObject({ name: 'Simple' });
    const r = await addRecipe(router, { tagIds: [t.id] });
    expect((await router.call('DELETE', `/tags/${t.id}`, as())).status).toBe(204);
    expect(((await router.call('GET', `/recipes/${r.id}`, as('u1', 'view'))).body as { tagIds: string[] }).tagIds).toEqual([]);
    expect((await router.call('PATCH', `/tags/${t.id}`, { ...as(), body: { name: 'x' } })).status).toBe(404);
  });

  it('names are unique case-insensitively (409), also on rename', async () => {
    const { router } = await setup();
    await router.call('POST', '/tags', { ...as(), body: { name: 'Easy' } });
    expect((await router.call('POST', '/tags', { ...as(), body: { name: 'easy' } })).status).toBe(409);
    const b = (await router.call('POST', '/tags', { ...as(), body: { name: 'Hard' } })).body as { id: string };
    expect((await router.call('PATCH', `/tags/${b.id}`, { ...as(), body: { name: 'EASY' } })).status).toBe(409);
    expect((await router.call('PATCH', `/tags/${b.id}`, { ...as(), body: { name: 'hard' } })).status).toBe(200);
  });

  it('writes need edit, reads need view, names are validated', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/tags', { ...as('u1', 'view'), body: { name: 'A' } })).status).toBe(403);
    expect((await router.call('POST', '/tags', { ...as(), body: { name: ' ' } })).status).toBe(422);
  });
});
