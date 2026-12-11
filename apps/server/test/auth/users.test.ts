import { afterEach, describe, expect, it } from 'vitest';
import { makeAuthEnv, type AuthEnv } from './env.ts';

let env: AuthEnv;
afterEach(async () => {
  await env.app.close();
});

describe('GET /api/users', () => {
  it('member gets id and name only', async () => {
    env = await makeAuthEnv({ auth: { verifyPassword: () => Promise.resolve(true) } });
    const ada = await env.addUser('Ada', 'admin');
    const ben = await env.addUser('Ben', 'member');
    const { cookie } = await env.login('Ben');
    const res = await env.app.inject({ method: 'GET', url: '/api/users', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { id: ada.id, name: 'Ada' },
      { id: ben.id, name: 'Ben' },
    ]);
  });

  it('unauthenticated is 401', async () => {
    env = await makeAuthEnv();
    expect((await env.app.inject({ method: 'GET', url: '/api/users' })).statusCode).toBe(401);
  });
});
