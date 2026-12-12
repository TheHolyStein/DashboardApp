import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { DashError } from '@dash/contract';
import { extractRecipe, parseIsoDuration } from '../server/import/index.js';
import { findRecipe } from '../server/import/jsonld.js';
import server from '../server/index.js';
import { as, setup } from './helpers.js';

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/import/${name}.html`, import.meta.url), 'utf8');
const BASE = 'https://kitchen.example.com/r/1';
const run = (name: string) => extractRecipe(fixture(name), BASE);

describe('parseIsoDuration', () => {
  it('reads hours, minutes, days', () => {
    expect(parseIsoDuration('PT1H15M')).toBe(75);
    expect(parseIsoDuration('PT45M')).toBe(45);
    expect(parseIsoDuration('P1DT1H')).toBe(1500);
  });
  it('rejects anything else', () => {
    for (const bad of ['', 'P', 'PT', '75', 'abc', 'PT-5M', null, 12]) expect(parseIsoDuration(bad)).toBeNull();
  });
});

describe('extractRecipe', () => {
  it('maps a simple JSON-LD recipe', () => {
    const r = run('jsonld-simple');
    expect(r.draft.title).toBe('Simple tomato soup');
    expect(r.draft.servings).toBe(4);
    expect(r.draft.prepMin).toBe(10);
    expect(r.draft.cookMin).toBe(75);
    expect(r.draft.ingredients).toHaveLength(3);
    expect(r.draft.steps).toHaveLength(2);
    expect(r.imageSrc).toBe('https://kitchen.example.com/img/soup.png');
    expect(r.keywords).toEqual(['soup', 'quick', 'Starter']);
    expect(r.warnings).toEqual([]);
  });

  it('parses nutrition numbers, decimal commas and sodium to salt', () => {
    expect(run('jsonld-simple').draft.nutrition).toEqual({ kcal: 320, proteinG: 12, fatG: 1.2, saltG: 2 });
  });

  it('finds the Recipe inside @graph', () => {
    const r = run('jsonld-graph');
    expect(r.draft.title).toBe('Graph pancakes');
    expect(r.draft.ingredients).toHaveLength(3);
    expect(r.draft.steps?.map((s) => s.text)).toEqual(['Mix the batter.', 'Fry in a pan.']);
    expect(r.draft.cookMin).toBe(30);
  });

  it('accepts @type as an array', () => {
    const r = run('jsonld-array-type');
    expect(r.draft.title).toBe('Dual typed stew');
    expect(r.draft.ingredients).toHaveLength(2);
    expect(r.draft.steps).toEqual([{ section: null, text: 'Brown the beef' }]);
  });

  it('keeps HowToSection names on steps', () => {
    const r = run('howto-sections');
    expect(r.draft.steps).toEqual([
      { section: 'Base', text: 'Cream butter and sugar.' },
      { section: 'Base', text: 'Add eggs.' },
      { section: 'Frosting', text: 'Whip the cream.' },
    ]);
  });

  it('decodes entities and strips tags', () => {
    const r = run('entities');
    expect(r.draft.title).toBe('Crème brûlée');
    expect(r.draft.description).toBe('Sweet & creamy');
    expect(r.draft.ingredients?.map((i) => i.raw)).toEqual(['2 cups cream', '4 egg yolks & sugar']);
    expect(JSON.stringify(r.draft)).not.toMatch(/<\/?[a-z]/i);
  });

  it('skips an invalid JSON-LD block with a warning and uses the next one', () => {
    const r = run('broken-block');
    expect(r.draft.title).toBe('Rescued rice');
    expect(r.draft.steps).toHaveLength(2);
    expect(r.warnings).toEqual(['invalid-json-ld']);
  });

  it('falls back to microdata', () => {
    const r = run('microdata');
    expect(r.draft.title).toBe('Garlic bread');
    expect(r.draft.ingredients?.map((i) => i.raw)).toEqual(['1 baguette', '3 cloves garlic', '50 g butter']);
    expect(r.draft.servings).toBe(6);
    expect(r.draft.prepMin).toBe(15);
    expect(r.draft.steps).toHaveLength(1);
    expect(r.imageSrc).toBe('https://kitchen.example.com/img/bread.jpg');
    expect(r.warnings).toEqual([]);
  });

  it('with no structured data keeps the og:title and image', () => {
    const r = run('none');
    expect(r.draft.title).toBe('A page & more');
    expect(r.imageSrc).toBe('https://img.example.com/cover.jpg');
    expect(r.warnings).toContain('no-structured-data');
  });

  it('survives garbage', () => {
    for (const html of ['', '<<<>>>', '<script type="application/ld+json">null</script>', '<div itemscope itemtype="x"><span itemprop="a">']) {
      expect(() => extractRecipe(html, BASE)).not.toThrow();
    }
  });

  it('caps ingredient count and text length', () => {
    const many = Array.from({ length: 300 }, (_, i) => `${i} g thing`);
    const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'x'.repeat(500), recipeIngredient: many })}</script>`;
    const r = extractRecipe(html, BASE);
    expect(r.draft.ingredients).toHaveLength(200);
    expect(r.draft.title?.length).toBe(200);
  });
});

describe('hostile pages', () => {
  const ld = (o: unknown): string => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

  const script = (json: string): string => `<script type="application/ld+json">${json}</script>`;

  it('deeply nested JSON-LD gives a draft, not a crash', () => {
    const nested = `${'{"name":'.repeat(10_000)}"x"${'}'.repeat(10_000)}`;
    const t = performance.now(); // loose budget: catches quadratic blow-up (minutes), not runner noise
    const r = extractRecipe(`${script(`{"@type":"Recipe","name":${nested},"recipeIngredient":["1 egg"]}`)}<title>T</title>`, BASE);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.draft.title).toBe('T'); // the nested name is dropped, the page title stands in
  });

  it('deeply nested @graph does not overflow', () => {
    const json = `${'{"@graph":['.repeat(5000)}{"@type":"Recipe","name":"deep"}${']}'.repeat(5000)}`;
    expect(() => extractRecipe(script(json), BASE)).not.toThrow();
  });

  it('50k nested elements with text stay fast', () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe">${'x<div>'.repeat(50_000)}`;
    const t = performance.now(); // loose budget: catches quadratic blow-up (minutes), not runner noise
    extractRecipe(html, BASE);
    expect(performance.now() - t).toBeLessThan(3000);
  });

  it('a million ingredients are cut before sanitising', () => {
    const html = ld({ '@type': 'Recipe', name: 'big', recipeIngredient: Array.from({ length: 1_000_000 }, () => '1 egg'), recipeInstructions: Array.from({ length: 100_000 }, () => 'Stir.'), keywords: Array.from({ length: 100_000 }, (_, i) => `k${i}`) });
    const t = performance.now(); // loose budget: catches quadratic blow-up (minutes), not runner noise
    const r = extractRecipe(html, BASE);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.draft.ingredients).toHaveLength(200);
    expect(r.draft.steps).toHaveLength(100);
    expect(r.keywords.length).toBeLessThanOrEqual(20);
  });

  it('ingredients carry parsed fields', () => {
    const r = extractRecipe(ld({ '@type': 'Recipe', name: 'p', recipeIngredient: ['2-3 cloves garlic, minced', 'salt to taste'] }), BASE);
    expect(r.draft.ingredients).toEqual([
      { raw: '2-3 cloves garlic, minced', qty: 2, qtyMax: 3, unit: 'clove', name: 'garlic', note: 'minced', category: expect.any(String) as string },
      { raw: 'salt to taste', qty: null, qtyMax: null, unit: null, name: 'salt to taste', note: null, category: expect.any(String) as string },
    ]);
  });
});

describe('POST /import', () => {
  const call = async (url: string, prep: (h: Awaited<ReturnType<typeof setup>>['host']) => void) => {
    const { host, router } = await setup();
    prep(host);
    const res = await router.call('POST', '/import', { ...as(), body: { url } });
    return { host, res, body: res.body as Record<string, unknown> };
  };

  it('returns a draft with the stored image and persists nothing else', async () => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#c33' } }).png().toBuffer();
    const { host, res, body } = await call('https://kitchen.example.com/r/1', (h) => {
      h.respond('https://kitchen.example.com/r/1', { data: fixture('jsonld-simple') });
      h.respond('https://kitchen.example.com/img/soup.png', { data: new Uint8Array(png) });
    });
    expect(res.status).toBe(200);
    const draft = body['draft'] as Record<string, unknown>;
    expect(draft['title']).toBe('Simple tomato soup');
    expect(draft['sourceUrl']).toBe('https://kitchen.example.com/r/1');
    expect(draft['imageUrl']).toBe(`/api/m/recipes/image/${draft['imageBlob'] as string}`);
    expect(body['suggestedTags']).toEqual(['soup', 'quick', 'Starter']);
    const blob = await host.store.blob.get(draft['imageBlob'] as string);
    expect(blob?.contentType).toBe('image/webp');
    expect(host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_recipes_recipes')?.n).toBe(0);
    expect(host.requests[0]?.opts).toMatchObject({ maxBytes: 3_000_000, timeoutMs: 15_000, rule: 'publicUrl' });
  });

  it('a bad image only adds a warning', async () => {
    const { res, body } = await call('https://kitchen.example.com/r/1', (h) => {
      h.respond('https://kitchen.example.com/r/1', { data: fixture('jsonld-simple') });
      h.respond(/soup\.png/, { data: new Uint8Array([1, 2, 3]) });
    });
    expect(res.status).toBe(200);
    expect(body['warnings']).toContain('image-failed');
    expect((body['draft'] as Record<string, unknown>)['imageBlob']).toBeUndefined();
  });

  it('a page with no recipe still gives a usable draft', async () => {
    const { res, body } = await call('https://kitchen.example.com/x', (h) => {
      h.respond(/x$/, { data: fixture('none') });
      h.respond(/cover\.jpg/, new DashError('upstream', 'nope'));
    });
    expect(res.status).toBe(200);
    expect((body['draft'] as Record<string, unknown>)['title']).toBe('A page & more');
    expect(body['warnings']).toContain('no-structured-data');
  });

  it('refuses a page that is not HTML', async () => {
    const { res, body } = await call('https://kitchen.example.com/r/1', (h) => h.respond(/.*/, { data: '{}', headers: { 'Content-Type': 'application/json' } }));
    expect(res.status).toBe(422);
    expect((body['error'] as { details: unknown }).details).toEqual({ reason: 'not-html' });
  });

  it('asks for HTML', async () => {
    const { host } = await call('https://kitchen.example.com/r/1', (h) => h.respond(/.*/, { data: fixture('none') }));
    expect(host.requests[0]?.opts?.headers?.['Accept']).toContain('text/html');
  });

  it('refuses an SVG image and an oversized-pixel image, keeping the draft', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');
    const huge = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#000' } }).png().toBuffer();
    for (const bytes of [svg, new Uint8Array(huge)]) {
      const { res, body } = await call('https://kitchen.example.com/r/1', (h) => {
        h.respond('https://kitchen.example.com/r/1', { data: fixture('jsonld-simple') });
        h.respond(/soup\.png/, { data: bytes });
      });
      expect(res.status).toBe(200);
      expect(body['warnings']).toContain('image-failed');
      expect((body['draft'] as Record<string, unknown>)['imageBlob']).toBeUndefined();
    }
  });

  it('a failing fetch is 502 upstream, never 500', async () => {
    for (const reply of [new Error('socket hang up'), new DashError('upstream', 'down'), { status: 404, data: '' }]) {
      const { res, body } = await call('https://kitchen.example.com/r/1', (h) => h.respond(/.*/, reply));
      expect(res.status).toBe(502);
      expect((body['error'] as { code: string }).code).toBe('upstream');
    }
  });

  it('a guard refusal surfaces as forbidden', async () => {
    const { res, body } = await call('http://127.0.0.1/', (h) => h.respond(/.*/, new DashError('forbidden', 'address not allowed')));
    expect(res.status).toBe(403);
    expect((body['error'] as { code: string }).code).toBe('forbidden');
  });

  it('rejects non-http URLs and view-level callers', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/import', { ...as(), body: { url: 'file:///etc/passwd' } })).status).toBe(422);
    expect((await router.call('POST', '/import', { ...as('u1', 'view'), body: { url: 'https://a.example.com/' } })).status).toBe(403);
  });
});

describe('import image sweep', () => {
  const job = (host: Awaited<ReturnType<typeof setup>>['host']) => server.jobs!['sweep-images']!({ host, instance: null, signal: new AbortController().signal });
  const doImport = async () => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#c33' } }).png().toBuffer();
    const { host, router } = await setup();
    host.respond('https://kitchen.example.com/r/1', { data: fixture('jsonld-simple') });
    host.respond('https://kitchen.example.com/img/soup.png', { data: new Uint8Array(png) });
    const res = await router.call('POST', '/import', { ...as(), body: { url: 'https://kitchen.example.com/r/1' } });
    const key = ((res.body as { draft: { imageBlob: string } }).draft).imageBlob;
    return { host, router, key };
  };

  it('deletes an unreferenced import image after 24 h but not before', async () => {
    const { host, key } = await doImport();
    host.advance(23 * 3_600_000);
    await job(host);
    expect(await host.store.blob.get(key)).toBeDefined();
    host.advance(2 * 3_600_000);
    await job(host);
    expect(await host.store.blob.get(key)).toBeUndefined();
    expect(await host.store.keys('import-image:')).toEqual([]);
  });

  it('keeps an image a recipe references', async () => {
    const { host, router, key } = await doImport();
    const res = await router.call('POST', '/recipes', { ...as(), body: { title: 'Soup', servings: 2, ingredients: [], steps: [], tagIds: [], imageBlob: key } });
    expect(res.status).toBe(200);
    host.advance(48 * 3_600_000);
    await job(host);
    expect(await host.store.blob.get(key)).toBeDefined();
  });
});

describe('findRecipe node budget', () => {
  it('stops a wide walk and returns what was found', () => {
    const wide = Array.from({ length: 200 }, () => ({ '@graph': Array.from({ length: 200 }, () => ({ '@type': 'Thing' })) }));
    const late = [...wide, { '@type': 'Recipe', name: 'late' }];
    expect(findRecipe(late)).toBeNull();
    expect(findRecipe([{ '@type': 'Recipe', name: 'early' }, ...wide])).toMatchObject({ name: 'early' });
  });
});
