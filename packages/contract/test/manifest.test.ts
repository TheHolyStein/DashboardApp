import { test, expect } from 'vitest';
import { z } from 'zod';
import { validateManifest, type ModuleManifest } from '../src/index.js';

const base = (): ModuleManifest => ({ id:'clock', name:'Clock', description:'', version:'1.0.0', icon:'clock',
  scope:'user', multiInstance:true, tile:{ default:{w:3,h:2}, min:{w:2,h:1}, max:{w:6,h:4} },
  settings:z.object({}), config:z.object({}), levels:['view'], jobs:[], publishes:[], subscribes:[], outbound:[] });
test('valid manifest has no problems', () => expect(validateManifest(base())).toEqual([]));
test('rejects bad id', () => expect(validateManifest({ ...base(), id:'Clock!' })).toEqual([expect.stringContaining('does not match')]));
test('rejects default smaller than min', () =>
  expect(validateManifest({ ...base(), tile:{ default:{w:1,h:1}, min:{w:2,h:1}, max:{w:6,h:4} } })).toHaveLength(1));
test('rejects tile wider than grid', () =>
  expect(validateManifest({ ...base(), tile:{ default:{w:3,h:2}, min:{w:2,h:1}, max:{w:13,h:4} } })).toHaveLength(1));
test('rejects duplicate job names and interval < 5', () =>
  expect(validateManifest({ ...base(), jobs:[
    { name:'a', intervalSec:60, mode:'always', per:'module' },
    { name:'a', intervalSec:1,  mode:'always', per:'module' } ] })).toHaveLength(2));
test('rejects non-positive tile sizes', () => {
  const p = validateManifest({ ...base(), tile:{ default:{w:3,h:2}, min:{w:0,h:1}, max:{w:6,h:4} } });
  expect(p).toContain('tile min size must be at least 1x1');
});
test('rejects timeoutSec <= 0', () => {
  const p = validateManifest({ ...base(), jobs:[{ name:'a', intervalSec:60, mode:'always', per:'module', timeoutSec:0 }] });
  expect(p).toEqual(['job "a" timeoutSec must be > 0']);
});
test('rejects host rule with scheme', () =>
  expect(validateManifest({ ...base(), outbound:[{ kind:'host', host:'https://x.org/a' }] })).toEqual([expect.stringContaining('bare hostname')]));
test('rejects unknown event name', () =>
  expect(validateManifest({ ...base(), publishes:['nope.event' as never] })).toHaveLength(1));

test('validates declared secret names', () => {
  expect(validateManifest({ ...base(), secrets: [{ name: 'password', label: 'Password' }, { name: 'a.b-c_d', label: 'x' }] })).toEqual([]);
  expect(validateManifest({ ...base(), secrets: [{ name: '../x', label: 'x' }] })).toHaveLength(1);
  expect(validateManifest({ ...base(), secrets: [{ name: 'a', label: 'x' }, { name: 'a', label: 'y' }] })).toHaveLength(1);
});

const secretField = () => z.string().optional().meta({ widget: 'secret' });
test('rejects the secret widget in instance settings (also nested and in lists)', () => {
  expect(validateManifest({ ...base(), settings: z.object({ k: secretField() }) })).toHaveLength(1);
  expect(validateManifest({ ...base(), settings: z.object({ g: z.object({ k: secretField() }) }) })).toHaveLength(1);
  expect(validateManifest({ ...base(), settings: z.object({ l: z.array(z.object({ k: secretField() })) }) })).toHaveLength(1);
});
test('config: secret widget allowed at top level and in groups, rejected in lists, name must match', () => {
  expect(validateManifest({ ...base(), config: z.object({ k: secretField(), g: z.object({ t: secretField() }) }) })).toEqual([]);
  expect(validateManifest({ ...base(), config: z.object({ l: z.array(z.object({ k: secretField() })) }) })).toHaveLength(1);
  expect(validateManifest({ ...base(), config: z.object({ l: z.array(secretField()) }) })).toHaveLength(1);
  expect(validateManifest({ ...base(), config: z.object({ _bad: secretField() }) })).toHaveLength(1);
});

const sec = () => z.string().meta({ widget: 'secret' });
const containers: Record<string, () => z.ZodType> = {
  array: () => z.array(z.object({ k: sec() })),
  'array of secrets': () => z.array(sec()),
  union: () => z.union([z.object({ k: sec() }), z.object({ x: z.string() })]),
  discriminatedUnion: () =>
    z.discriminatedUnion('t', [z.object({ t: z.literal('a'), k: sec() }), z.object({ t: z.literal('b') })]),
  intersection: () => z.intersection(z.object({ a: z.string() }), z.object({ k: sec() })),
  record: () => z.record(z.string(), sec()),
  tuple: () => z.tuple([z.string(), sec()]),
  'tuple rest': () => z.tuple([z.string()]).rest(sec()),
  pipe: () => z.object({ k: sec() }).pipe(z.object({ k: z.string() })),
  transform: () => z.object({ k: sec() }).transform((v) => v),
  lazy: () => z.lazy(() => z.object({ k: sec() })),
  catch: () => z.object({ k: sec() }).catch({ k: '' }),
  map: () => z.map(z.string(), sec()),
  'optional union': () => z.union([z.object({ k: sec() }), z.null()]).optional(),
};
for (const [name, mk] of Object.entries(containers)) {
  test(`secret under ${name}: rejected in settings and in config`, () => {
    expect(validateManifest({ ...base(), settings: z.object({ f: mk() }) }).length).toBeGreaterThan(0);
    expect(validateManifest({ ...base(), config: z.object({ f: mk() }) }).length).toBeGreaterThan(0);
  });
}
test('config secret on a plain object path (wrappers allowed) is accepted', () => {
  const s = z.object({ a: z.object({ b: z.string().optional().meta({ widget: 'secret' }) }).nullable().default(null as never) });
  expect(validateManifest({ ...base(), config: z.object({ g: s, k: z.string().default('').meta({ widget: 'secret' }) }) })).toEqual([]);
});
test('a recursive lazy schema does not hang and is still searched', () => {
  const node: z.ZodType = z.lazy(() => z.object({ next: node.optional(), k: sec().optional() }));
  expect(validateManifest({ ...base(), config: z.object({ n: node }) }).length).toBeGreaterThan(0);
  const clean: z.ZodType = z.lazy(() => z.object({ next: clean.optional() }));
  expect(validateManifest({ ...base(), settings: z.object({ n: clean }) })).toEqual([]);
});
test('rejects unknown query in provides and queries', () => {
  expect(validateManifest({ ...base(), provides:['x.y' as never] })).toEqual(['unknown query "x.y"']);
  expect(validateManifest({ ...base(), queries:['x.y' as never] })).toEqual(['unknown query "x.y"']);
});
test('rejects non-integer page.order', () =>
  expect(validateManifest({ ...base(), page:{ order:1.5, title:'Cal', icon:'calendar' } })).toEqual(['page.order must be an integer']));
test('accepts page, provides, queries and defaultLevel', () =>
  expect(validateManifest({ ...base(), levels:['view','edit'], defaultLevel:'edit', page:{ order:1, title:'Cal', icon:'calendar' },
    provides:['dated.items'], queries:['shopping.needs'] })).toEqual([]));
test('rejects defaultLevel not in levels', () =>
  expect(validateManifest({ ...base(), defaultLevel:'edit' })).toEqual(['defaultLevel "edit" not in levels']));
