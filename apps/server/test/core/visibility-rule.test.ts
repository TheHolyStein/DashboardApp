import { describe, expect, it } from 'vitest';
import { openDb } from '../../src/core/db.ts';
import { migrateCore } from '../../src/core/migrate.ts';
import { accessPage } from '../../src/core/instances.ts';
import { canSeePage, createVisibility } from '../../src/core/visibility.ts';

describe('canSeePage: one rule, every consumer agrees', () => {
  it('truth table', () => {
    expect(canSeePage({ owner_id: 'a', shared: 0 }, 'a')).toBe(true);
    expect(canSeePage({ owner_id: 'a', shared: 0 }, 'b')).toBe(false);
    expect(canSeePage({ owner_id: 'a', shared: 1 }, 'b')).toBe(true);
    expect(canSeePage({ ownerId: 'a', shared: 0 }, 'root')).toBe(false);
  });

  it('accessPage and the visibility SQL give the same answer as canSeePage', () => {
    const db = openDb(':memory:');
    migrateCore(db);
    db.exec(`INSERT INTO pages (id, owner_id, name, shared) VALUES ('pa', 'alice', 'A', 0), ('ps', 'alice', 'S', 1);
      INSERT INTO instances (id, module_id, page_id) VALUES ('ia', 'm', 'pa'), ('is', 'm', 'ps')`);
    const vis = createVisibility(db, () => ['alice', 'bob', 'root']);
    for (const uid of ['alice', 'bob', 'root', 'nobody']) {
      const user = { id: uid, name: uid, handle: uid, role: 'member' as const };
      for (const [pid, iid] of [['pa', 'ia'], ['ps', 'is']] as const) {
        const page = db.prepare('SELECT * FROM pages WHERE id = ?').get(pid) as { owner_id: string; shared: number };
        const expected = canSeePage(page, uid);
        let accessible = true;
        try { accessPage(db, user, pid, false); } catch { accessible = false; }
        expect(accessible, `accessPage ${uid} ${pid}`).toBe(expected);
        expect(vis.visibleInstances(uid).some((i) => i.instanceId === iid), `visibleInstances ${uid} ${iid}`).toBe(expected);
        // viewersOf lists known users only (a shared page's audience is allUsers)
        expect(vis.viewersOf('m', iid).includes(uid), `viewersOf ${uid} ${iid}`).toBe(expected && uid !== 'nobody');
      }
    }
  });
});
