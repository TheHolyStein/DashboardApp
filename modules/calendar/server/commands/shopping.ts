import type { CommandPlugin, Derived } from './types.js';

/** `#shopping a, b`: one basket item per item. */
export const shopping: CommandPlugin = {
  syntax: '#shopping item, item',
  match: (t) => t.kind === 'tag' && t.name === 'shopping',
  derive({ token, key, creatorId }) {
    if (token.kind !== 'tag') return [];
    const items = [...new Set(token.args.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 50);
    return items.map((title): Derived => {
      const sourceKey = key('shopping', title.toLowerCase());
      return {
        sourceKey,
        kind: 'event',
        name: 'basket.add.request',
        payload: { sourceKey, name: title.slice(0, 200), qty: null, unit: null, note: null, createdBy: creatorId },
        removeWith: { name: 'basket.remove.request', payload: { sourceKey } },
      };
    });
  },
};
