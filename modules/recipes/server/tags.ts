import { z } from 'zod';
import { DashError, type ModuleDb } from '@dash/contract';
import { newId } from '@dash/module-kit';

export const TagInput = z.object({
  name: z.string().trim().min(1).max(40),
  colour: z.string().trim().max(32).nullable().optional(),
});
export type TagInput = z.infer<typeof TagInput>;
export const TagPatch = z.object({ name: TagInput.shape.name.optional(), colour: TagInput.shape.colour });

export interface Tag {
  id: string;
  name: string;
  colour: string | null;
}

export const listTags = (db: ModuleDb): Tag[] =>
  db.all<Tag>('SELECT id, name, colour FROM m_recipes_tags ORDER BY name COLLATE NOCASE');

function clash(db: ModuleDb, name: string, exceptId: string): boolean {
  return db.get('SELECT 1 AS x FROM m_recipes_tags WHERE name = ? COLLATE NOCASE AND id <> ?', [name, exceptId]) !== undefined;
}

const taken = (): DashError => new DashError('conflict', 'a tag with that name already exists');

export function createTag(db: ModuleDb, input: TagInput, now: Date): Tag {
  if (clash(db, input.name, '')) throw taken();
  const tag: Tag = { id: newId(now), name: input.name, colour: input.colour ?? null };
  db.run('INSERT INTO m_recipes_tags (id, name, colour) VALUES (?, ?, ?)', [tag.id, tag.name, tag.colour]);
  return tag;
}

export function updateTag(db: ModuleDb, id: string, patch: z.infer<typeof TagPatch>): Tag {
  const cur = db.get<Tag>('SELECT id, name, colour FROM m_recipes_tags WHERE id = ?', [id]);
  if (!cur) throw new DashError('not_found', 'tag not found');
  const next: Tag = { id, name: patch.name ?? cur.name, colour: patch.colour === undefined ? cur.colour : patch.colour };
  if (clash(db, next.name, id)) throw taken();
  db.run('UPDATE m_recipes_tags SET name = ?, colour = ? WHERE id = ?', [next.name, next.colour, id]);
  return next;
}

export function deleteTag(db: ModuleDb, id: string): void {
  db.transaction(() => {
    db.run('DELETE FROM m_recipes_recipe_tags WHERE tag_id = ?', [id]);
    db.run('DELETE FROM m_recipes_tags WHERE id = ?', [id]);
  });
}
