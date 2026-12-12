import { test, expect } from 'vitest';
import { DatedItem, queries } from '../src/index.js';

const item = {
  id: 'a', kind: 'event', title: 'T', start: '2026-12-11T10:00:00.000Z', end: null, allDay: false,
  icon: null, color: null, done: null, createdBy: null, creatorLabel: null, href: '/?p=calendar', toggleUrl: null,
};
test('DatedItem accepts a full item', () => expect(DatedItem.parse(item)).toEqual(item));
test('DatedItem rejects a missing href', () => {
  const rest: Partial<typeof item> = { ...item };
  delete rest.href;
  expect(DatedItem.safeParse(rest).success).toBe(false);
});
test('shopping.needs args reject a non-string range', () =>
  expect(queries['shopping.needs'].args.safeParse({ from: 1 }).success).toBe(false));
