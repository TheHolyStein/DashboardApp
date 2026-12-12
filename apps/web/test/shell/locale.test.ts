import { render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLocale, languageOf, pickStrings, t } from '../../src/lib/i18n.js';
import { session } from '../../src/lib/session.svelte.js';
import App from '../../src/shell/App.svelte';
import { makeHarness, makeTheme } from '../theme/fixtures/harness.svelte.js';
import { server } from '../setup.js';
import { makeMe } from './helpers.js';

afterEach(() => applyLocale('en'));

describe('applyLocale', () => {
  it('shows German for de* locales and English otherwise', async () => {
    expect(t('login.submit', 'Sign in')).toBe('Sign in');
    await applyLocale('de-DE');
    expect(t('login.submit', 'Sign in')).toBe('Anmelden');
    expect(t('grid.moved', 'x', { title: 'Uhr', x: 2, y: 3 })).toBe('Uhr nach Spalte 2, Zeile 3 verschoben');
    await applyLocale('de-AT');
    expect(t('login.submit', 'Sign in')).toBe('Anmelden');
    await applyLocale('en-GB');
    expect(t('login.submit', 'Sign in')).toBe('Sign in');
    await applyLocale('de');
    await applyLocale(undefined);
    expect(t('login.submit', 'Sign in')).toBe('Sign in');
  });

  it('a slower load that was overtaken does not win', async () => {
    const first = applyLocale('de');
    await applyLocale('en');
    await first;
    expect(t('login.submit', 'Sign in')).toBe('Sign in');
  });

  it('a key without a German text falls back to the English fallback', async () => {
    await applyLocale('de');
    expect(t('some.unknown.key', 'Fallback {n}', { n: 1 })).toBe('Fallback 1');
  });
});

describe('pickStrings', () => {
  const strings = { en: { a: 'en' }, de: { a: 'de' }, 'de-AT': { a: 'at' } };
  it('uses the exact tag, then its language, and never another language', () => {
    expect(pickStrings(strings, 'de-AT')).toBe(strings['de-AT']);
    expect(pickStrings(strings, 'de-DE')).toBe(strings.de);
    expect(pickStrings(strings, 'en-GB')).toBe(strings.en);
    expect(pickStrings({ en: { a: 'en' } }, 'de-DE')).toBeUndefined();
    expect(pickStrings(strings, undefined)).toBe(strings.en);
    expect(languageOf('DE_at')).toBe('de');
  });
});

describe('theme voice and language', () => {
  const voice = makeTheme('voice', { strings: { en: { greet: 'Hail, {name}' } } });
  const ok = (m: typeof voice) => () => Promise.resolve({ default: m });
  const build = (locale: string) =>
    makeHarness({
      themes: { default: ok(makeTheme('default')), voice: ok(voice) },
      locale,
      localeStrings: { greet: 'Hallo {name}' },
    });

  it('a theme with only English strings does not override German', async () => {
    const h = build('de-DE');
    await h.engine.set('voice');
    expect(h.engine.t('greet', 'Hi {name}', { name: 'Ann' })).toBe('Hallo Ann');
  });

  it('the same theme keeps its voice for English', async () => {
    const h = build('en-GB');
    await h.engine.set('voice');
    expect(h.engine.t('greet', 'Hi {name}', { name: 'Ann' })).toBe('Hail, Ann');
  });

  it('theme strings for the language win over the German base text', async () => {
    const de = makeTheme('de-voice', { strings: { en: { greet: 'Hail' }, de: { greet: 'Seid gegrüßt, {name}' } } });
    const h = makeHarness({ themes: { default: ok(makeTheme('default')), 'de-voice': ok(de) }, locale: 'de-AT', localeStrings: { greet: 'Hallo {name}' } });
    await h.engine.set('de-voice');
    expect(h.engine.t('greet', 'Hi', { name: 'Ann' })).toBe('Seid gegrüßt, Ann');
  });
});

describe('the app follows the saved locale', () => {
  it('switches without a reload when the preference changes', async () => {
    server.use(http.get('/api/me', () => HttpResponse.json(makeMe({ prefs: { theme: 'default', modePolicy: 'system', locale: 'de-DE', timeZone: 'UTC' } }))));
    render(App);
    expect(await screen.findByRole('button', { name: 'Kontomenü für Alice' })).toBeTruthy();
    const me = session.me!;
    session.me = { ...me, prefs: { ...me.prefs, locale: 'en' } };
    await waitFor(() => expect(screen.getByRole('button', { name: 'Account menu for Alice' })).toBeTruthy());
    session.me = { ...me, prefs: { ...me.prefs, locale: 'de' } };
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kontomenü für Alice' })).toBeTruthy());
  });
});
