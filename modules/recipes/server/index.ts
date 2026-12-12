import { z } from 'zod';
import { BinaryResponse, DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest from '../manifest.js';
import { datedItems, shoppingNeeds } from './answers.js';
import { importRecipe, sweepImportImages } from './import/index.js';
import { migrations } from './migrations.js';
import { addEntry, getEntry, patchEntry, PlanInput, PlanPatch, PlanQuery, planBetween, removeEntry } from './plan.js';
import { BLOB_RE, createRecipe, deleteRecipe, getRecipe, ListQuery, listRecipes, RecipeInput, RecipeUpdate, updateRecipe } from './recipes.js';
import { buildSnapshot, householdToday } from './snapshot.js';
import { createTag, deleteTag, listTags, TagInput, TagPatch, updateTag } from './tags.js';

const ImportInput = z.object({
  url: z.string().trim().max(2000).refine((u) => /^https?:\/\//i.test(u) && URL.canParse(u), 'not an http(s) URL'),
});

const IMAGE_TYPE = 'image/webp';
const CACHE = 'private, max-age=604800';
const notFound = (what: string): DashError => new DashError('not_found', `${what} not found`);

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  /** After a write: tell the query consumers and refresh the tile. Failures are logged, never thrown into the request. */
  const changed = async (host: HostServices): Promise<void> => {
    try {
      host.bus.publish('query.changed', { name: 'dated.items', source: 'recipes' });
      host.bus.publish('query.changed', { name: 'shopping.needs', source: 'recipes' });
      pusherOf().push(null, await buildSnapshot(host));
    } catch (err) {
      host.log.error('recipes: refreshing after a change failed', { err: String(err) });
    }
  };

  return defineServer({
    manifest,
    migrations,
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    jobs: {
      // "Today" moves with the clock, not only with writes.
      today: async ({ host }) => {
        pusherOf().push(null, await buildSnapshot(host));
      },
      'sweep-images': ({ host }) => sweepImportImages(host),
    },
    answer: {
      'dated.items': (ctx, args, host) => datedItems(host, ctx, args),
      'shopping.needs': (ctx, args, host) => shoppingNeeds(host, ctx, args),
    },
    routes(r, host) {
      const db = host.store.db;

      r.get('/recipes', { level: 'view', query: ListQuery }, (req) => listRecipes(db, req.query.q, req.query.tags));
      r.get('/recipes/:id', { level: 'view' }, (req) => getRecipe(db, req.params['id'] ?? '') ?? Promise.reject(notFound('recipe')));
      r.post('/recipes', { level: 'edit', body: RecipeInput }, async (req) => {
        const recipe = createRecipe(db, req.body, req.user.id, host.now());
        await changed(host);
        return recipe;
      });
      r.put('/recipes/:id', { level: 'edit', body: RecipeUpdate }, async (req) => {
        const { version, ...input } = req.body;
        const recipe = updateRecipe(db, req.params['id'] ?? '', version, input, host.now());
        await changed(host);
        return recipe;
      });
      r.delete('/recipes/:id', { level: 'edit' }, async (req) => {
        deleteRecipe(db, req.params['id'] ?? '', await householdToday(host), host.now());
        await changed(host);
        return undefined;
      });

      r.post('/import', { level: 'edit', body: ImportInput }, (req) => importRecipe(host, req.body.url));

      r.get('/tags', { level: 'view' }, () => listTags(db));
      r.post('/tags', { level: 'edit', body: TagInput }, (req) => createTag(db, req.body, host.now()));
      r.patch('/tags/:id', { level: 'edit', body: TagPatch }, (req) => updateTag(db, req.params['id'] ?? '', req.body));
      r.delete('/tags/:id', { level: 'edit' }, (req) => {
        deleteTag(db, req.params['id'] ?? '');
        return undefined;
      });

      r.get('/plan', { level: 'view', query: PlanQuery }, (req) => planBetween(db, req.query.from, req.query.to));
      r.post('/plan', { level: 'edit', body: PlanInput }, async (req) => {
        const entry = addEntry(db, req.body, req.user.id, host.now());
        await changed(host);
        return entry;
      });
      r.patch('/plan/:id', { level: 'edit', body: PlanPatch }, async (req) => {
        const entry = patchEntry(db, req.params['id'] ?? '', req.body, host.now());
        await changed(host);
        return entry;
      });
      r.delete('/plan/:id', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        if (getEntry(db, id)) {
          removeEntry(db, id);
          await changed(host);
        }
        return undefined;
      });

      r.get('/image/:blob', { level: 'view' }, async (req) => {
        const name = req.params['blob'] ?? '';
        if (!BLOB_RE.test(name)) throw notFound('image');
        const blob = await host.store.blob.get(name);
        if (!blob) throw notFound('image');
        return new BinaryResponse(blob.data, IMAGE_TYPE, CACHE);
      });
    },
  });
}

export default createServer();
