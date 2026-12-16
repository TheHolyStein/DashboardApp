import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, loadFixture, type MockHost } from '@dash/module-kit/testing';
import server, { bundledFor, createServer, parseOpenTdb } from '../server/index.js';
import type { HistoryItem, Mine, Snapshot } from '../manifest.js';

const dir = import.meta.dirname + '/..';
const NOW = new Date('2026-12-12T10:00:00Z');
const A = { id: 'u1', name: 'Anna' };
const B = { id: 'u2', name: 'Ben' };

async function setup(respond = true) {
  const host = await createMockHostWithSetup(server, {
    now: NOW,
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Anna', handle: 'anna', role: 'admin', timeZone: 'UTC' },
        { id: 'u2', name: 'Ben', handle: 'ben', role: 'member', timeZone: 'UTC' },
      ]);
      if (respond) h.respond('opentdb.com', { data: loadFixture(dir, 'opentdb') });
    },
  });
  const router = createMockRouter(server, host);
  const job = () => server.jobs!['daily']!({ host, instance: null, signal: new AbortController().signal });
  return { host, router, job };
}
const last = (host: MockHost) => host.pushed[host.pushed.length - 1]?.data as Snapshot;
const correctIndex = (choices: string[]): number => choices.indexOf('Luc Besson');

describe('daily job', () => {
  it('fetches, decodes, builds the URL from config, and never leaks the answer', async () => {
    const { host, job } = await setup();
    host.setConfig({ category: 11, difficulty: 'medium' });
    await job();
    expect(host.requests[0]?.url).toBe('https://opentdb.com/api.php?amount=1&type=multiple&category=11&difficulty=medium');
    const snap = last(host);
    expect(snap.question).toBe('Which director made "Léon" & the \'Fifth Element\'?');
    expect(snap.category).toBe('Entertainment: Film & TV');
    expect(snap.source).toBe('opentdb');
    expect(snap.choices.slice().sort()).toEqual(['Jacques Audiard', 'Jean-Pierre Jeunet', 'Luc Besson', 'Ridley Scott']);
    expect(JSON.stringify(snap)).not.toContain('correct"');
    expect(Object.keys(snap)).not.toContain('correct');
  });

  it('falls back to the bundled set by date and marks the source', async () => {
    const { host, job } = await setup(false);
    host.respond('opentdb.com', new Error('down'));
    await job();
    const snap = last(host);
    expect(snap.source).toBe('bundled');
    expect(snap.question).toBe(bundledFor('2026-12-12').question);
  });

  it('falls back on an invalid payload and upgrades a bundled day while nobody answered', async () => {
    const { host, job } = await setup(false);
    const payload: Record<string, unknown> = { response_code: 1, results: [] };
    host.respond('opentdb.com', { data: payload });
    await job();
    expect(last(host).source).toBe('bundled');
    Object.assign(payload, loadFixture(dir, 'opentdb'));
    await job();
    expect(last(host).source).toBe('bundled'); // the failed attempt is remembered for an hour
    host.advance(3_700_000);
    await job();
    expect(last(host).source).toBe('opentdb');
  });

  it('keeps a bundled question once someone answered', async () => {
    const { host, router, job } = await setup(false);
    const payload: Record<string, unknown> = { response_code: 1, results: [] };
    host.respond('opentdb.com', { data: payload });
    await job();
    await router.call('POST', '/answer', { level: 'view', user: A, body: { qid: last(host).qid, choice: 0 } });
    Object.assign(payload, loadFixture(dir, 'opentdb'));
    await job();
    expect(last(host).source).toBe('bundled');
  });

  it('parseOpenTdb rejects duplicate answers', () => {
    const raw = { response_code: 0, results: [{ type: 'multiple', difficulty: 'easy', category: 'x', question: 'q', correct_answer: 'a', incorrect_answers: ['A', 'b', 'c'] }] };
    expect(parseOpenTdb(raw)).toBeUndefined();
  });

  it('the day follows the household zone, else the first admin zone', async () => {
    const { host, job } = await setup();
    host.setConfig({ timeZone: 'Pacific/Auckland' });
    await job();
    expect(last(host).date).toBe('2026-12-12'); // 23:00 in Auckland
    host.advance(2 * 3_600_000);
    await job();
    expect(last(host).date).toBe('2026-12-13');
    host.setConfig({ timeZone: 'Bad/Zone' });
    await job();
    expect(last(host).date).toBe('2026-12-12'); // admin zone UTC
  });
});

describe('answering', () => {
  it('answer reveals the result only to the caller; one answer per day', async () => {
    const { host, router, job } = await setup();
    await job();
    const choices = last(host).choices;
    const before = await router.call('GET', '/mine', { level: 'view', user: A });
    expect((before.body as Mine).correctAnswer).toBeNull();
    const idx = correctIndex(choices);
    const res = await router.call('POST', '/answer', { level: 'view', user: A, body: { qid: last(host).qid, choice: idx } });
    expect(res.body).toMatchObject({ answered: true, correct: true, correctAnswer: 'Luc Besson', streak: 1 });
    expect((await router.call('POST', '/answer', { level: 'view', user: A, body: { qid: last(host).qid, choice: idx } })).status).toBe(409);
    const other = await router.call('GET', '/mine', { level: 'view', user: B });
    expect(other.body).toMatchObject({ answered: false, correctAnswer: null });
    const snap = last(host);
    expect(snap.answeredToday).toEqual(['Anna']);
    expect(snap.scoreboard).toEqual([{ name: 'Anna', correct30: 1, streak: 1 }]);
    expect(JSON.stringify(snap)).not.toContain('"choice"');
  });

  it('wrong answer scores nothing; bad body 422; no question 404', async () => {
    const { host, router, job } = await setup();
    expect((await router.call('POST', '/answer', { level: 'view', user: A, body: { qid: 'x', choice: 0 } })).status).toBe(404);
    await job();
    const wrong = last(host).choices.indexOf('Ridley Scott');
    expect((await router.call('POST', '/answer', { level: 'view', user: B, body: { qid: last(host).qid, choice: wrong } })).body).toMatchObject({ correct: false, streak: 0 });
    expect((await router.call('POST', '/answer', { level: 'view', user: A, body: { qid: last(host).qid, choice: 9 } })).status).toBe(422);
    expect(last(host).scoreboard).toEqual([]);
  });

  it('streak continues across days and breaks after a missed day; history shows past days only', async () => {
    const { host, router, job } = await setup();
    const play = async (name: string) => {
      await job();
      const idx = last(host).choices.indexOf('Luc Besson');
      return router.call('POST', '/answer', { level: 'view', user: name === 'a' ? A : B, body: { qid: last(host).qid, choice: idx } });
    };
    await play('a');
    host.advance(86_400_000);
    // new day: the fixture question is the same text, still a fresh row
    expect(((await play('a')).body as Mine).streak).toBe(2);
    host.advance(2 * 86_400_000);
    await job();
    expect(last(host).scoreboard[0]).toMatchObject({ name: 'Anna', correct30: 2, streak: 0 });
    const hist = (await router.call('GET', '/history', { level: 'view', user: A })).body as HistoryItem[];
    expect(hist.map((h) => h.date)).toEqual(['2026-12-13', '2026-12-12']);
    expect(hist[0]?.myChoice).not.toBeNull();
    expect(hist[0]?.correctAnswer).toBe('Luc Besson');
    expect(hist.every((h) => h.date < last(host).date)).toBe(true);
    const todayHidden = (await router.call('GET', '/mine', { level: 'view', user: A })).body as Mine;
    expect(todayHidden.correctAnswer).toBeNull();
  });
});

describe('review fixes', () => {
  it('a stale question id gets 409 and records nothing', async () => {
    const { host, router, job } = await setup();
    await job();
    const stale = last(host).qid;
    host.advance(86_400_000); // next day: another row, another id
    await job();
    const res = await router.call('POST', '/answer', { level: 'view', user: A, body: { qid: stale, choice: 0 } });
    expect(res.status).toBe(409);
    expect(((await router.call('GET', '/mine', { level: 'view', user: A })).body as Mine).answered).toBe(false);
    expect(last(host).qid).not.toBe(stale);
  });

  it('a swapped question changes the id (bundled -> online upgrade)', async () => {
    const { host, job } = await setup(false);
    const payload: Record<string, unknown> = { response_code: 1, results: [] };
    host.respond('opentdb.com', { data: payload });
    await job();
    const first = last(host).qid;
    host.advance(3_700_000);
    Object.assign(payload, loadFixture(dir, 'opentdb'));
    await job();
    expect(last(host).qid).not.toBe(first);
  });

  it('retries a failed upgrade at most once an hour (persisted)', async () => {
    const { host, job } = await setup(false);
    host.respond('opentdb.com', new Error('down'));
    await job(); // creates the bundled row, one failed attempt
    host.advance(300_000);
    await job();
    host.advance(300_000);
    await job();
    expect(host.requests).toHaveLength(1);
    host.advance(3_600_000);
    await job();
    expect(host.requests).toHaveLength(2);
  });

  it('choice order comes from the injected random source, not the date', async () => {
    const mk = async (rand: () => number) => {
      const s = createServer(rand);
      const host = await createMockHostWithSetup(s, { now: NOW, prepare: (h) => h.respond('opentdb.com', { data: loadFixture(dir, 'opentdb') }) });
      await s.jobs!['daily']!({ host, instance: null, signal: new AbortController().signal });
      return last(host).choices;
    };
    const a = await mk(() => 0);
    const b = await mk(() => 0.99);
    expect(a).not.toEqual(b);
    expect(await mk(() => 0)).toEqual(a);
  });
});
