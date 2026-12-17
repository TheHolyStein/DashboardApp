import { z } from 'zod';
import { DashError, type HostServices, type ModuleInstance } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { STATUSES, settings, type BookView, type Lookup, type Overview, type Snapshot, type Status } from '../manifest.js';
import { addDays, dayDiff, isDate, localDate } from './dates.js';
import { applyPatch, cleanText, normalizeIsbn } from './logic.js';

const CHART_DAYS = 30;
/** A session can be logged for today and up to a year back. */
const MAX_BACK_DAYS = 365;
const TILE_BOOKS = 5;
const DEFAULT_GOAL = 12;

const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Title = z.string().trim().min(1).max(200);
const Author = z.string().trim().max(120);
const Pages = z.number().int().min(1).max(100_000);
const Page = z.number().int().min(0).max(100_000);
const Rating = z.number().int().min(1).max(5);

const NewBook = z.object({
  title: Title,
  author: Author.default(''),
  totalPages: Pages,
  status: z.enum(STATUSES).default('want'),
});
const PatchBook = z
  .object({
    title: Title.optional(),
    author: Author.optional(),
    totalPages: Pages.optional(),
    currentPage: Page.optional(),
    status: z.enum(STATUSES).optional(),
    rating: Rating.nullable().optional(),
    startedOn: DateText.nullable().optional(),
    finishedOn: DateText.nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'nothing to change');
const NewSession = z.object({ pages: z.number().int().min(1).max(5000), date: DateText.optional() });
const LookupQuery = z.object({ isbn: z.string().trim().min(1).max(24) });

interface BookRow {
  id: string;
  title: string;
  author: string;
  total_pages: number;
  current_page: number;
  status: Status;
  rating: number | null;
  started_on: string | null;
  finished_on: string | null;
}
type User = Awaited<ReturnType<HostServices['users']>>[number];
type Db = HostServices['store']['db'];

const BOOK_COLS = 'id, title, author, total_pages, current_page, status, rating, started_on, finished_on';
const toView = (r: BookRow): BookView => ({
  id: r.id,
  title: r.title,
  author: r.author,
  totalPages: r.total_pages,
  currentPage: r.current_page,
  status: r.status,
  rating: r.rating,
  startedOn: r.started_on,
  finishedOn: r.finished_on,
});

const goalOf = (instance: ModuleInstance | null): number => {
  const parsed = instance ? settings.safeParse(instance.settings) : null;
  return parsed?.success ? parsed.data.goal : DEFAULT_GOAL;
};

const OpenLibraryBook = z.object({
  title: z.string().optional(),
  number_of_pages: z.number().optional(),
  authors: z.array(z.object({ key: z.string() })).optional(),
});
const OpenLibraryAuthor = z.object({ name: z.string().optional() });
const AUTHOR_KEY = /^\/authors\/OL\d{1,12}A$/;

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('reading: setup has not run');
    return pusher;
  };

  const zoneIn = (users: User[], userId: string): string => users.find((u) => u.id === userId)?.timeZone ?? 'UTC';
  const zoneOf = async (host: HostServices, userId: string): Promise<string> => zoneIn(await host.users(), userId);

  const booksOf = (db: Db, ownerId: string): BookView[] =>
    db
      .all<BookRow>(`SELECT ${BOOK_COLS} FROM m_reading_books WHERE owner_id = ? ORDER BY updated_at DESC, id DESC`, [ownerId])
      .map(toView);

  const pagesOn = (db: Db, ownerId: string, from: string, to: string): Map<string, number> => {
    const rows = db.all<{ date: string; pages: number }>(
      'SELECT date, SUM(pages) AS pages FROM m_reading_sessions WHERE owner_id = ? AND date >= ? AND date <= ? GROUP BY date',
      [ownerId, from, to],
    );
    return new Map(rows.map((r) => [r.date, r.pages]));
  };

  const summary = (db: Db, ownerId: string, today: string, goal: number, books: BookView[]) => {
    const year = Number(today.slice(0, 4));
    const finishedThisYear = books.filter((b) => b.status === 'finished' && b.finishedOn?.startsWith(`${year}-`)).length;
    const todayPages = pagesOn(db, ownerId, today, today).get(today) ?? 0;
    return { date: today, year, goal, finishedThisYear, pagesToday: todayPages };
  };

  const overviewOf = (host: HostServices, ownerId: string, zone: string, goal: number): Overview => {
    const db = host.store.db;
    const today = localDate(host.now(), zone);
    const books = booksOf(db, ownerId);
    const from = addDays(today, -(CHART_DAYS - 1));
    const perDay = pagesOn(db, ownerId, from, today);
    const days = Array.from({ length: CHART_DAYS }, (_, i) => {
      const date = addDays(from, i);
      return { date, pages: perDay.get(date) ?? 0 };
    });
    const year = Number(today.slice(0, 4));
    const yearPages =
      db.get<{ pages: number | null }>('SELECT SUM(pages) AS pages FROM m_reading_sessions WHERE owner_id = ? AND date >= ? AND date <= ?', [
        ownerId,
        `${year}-01-01`,
        `${year}-12-31`,
      ])?.pages ?? 0;
    return { ...summary(db, ownerId, today, goal, books), pagesThisYear: yearPages, books, days };
  };

  const snapshotOf = (db: Db, ownerId: string, zone: string, now: Date, goal: number): Snapshot => {
    const today = localDate(now, zone);
    const books = booksOf(db, ownerId);
    const reading = books
      .filter((b) => b.status === 'reading')
      .slice(0, TILE_BOOKS)
      .map((b) => ({ id: b.id, title: b.title, author: b.author, totalPages: b.totalPages, currentPage: b.currentPage }));
    return { ...summary(db, ownerId, today, goal, books), reading };
  };

  /** Pushes each placed instance its owner's snapshot; the pusher drops unchanged ones. */
  const pushAll = async (host: HostServices, signal?: AbortSignal): Promise<void> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const [instances, users] = await wait(Promise.all([host.instances(), host.users()]));
    const now = host.now();
    const built = instances.map((inst) => ({
      inst,
      snap: snapshotOf(host.store.db, inst.ownerId, zoneIn(users, inst.ownerId), now, goalOf(inst)),
    }));
    const live = new Set((await wait(host.instances())).map((i) => i.id));
    for (const { inst, snap } of built) if (live.has(inst.id)) pusherOf().push(inst.id, snap);
  };

  /** After a write: read the caller's overview first (so it matches the write), then refresh snapshots. */
  const afterWrite = async (host: HostServices, userId: string, zone: string, goal: number): Promise<Overview> => {
    const overview = overviewOf(host, userId, zone, goal);
    try {
      await pushAll(host);
    } catch (err) {
      host.log.error('reading: refreshing snapshots failed', { err: String(err) });
    }
    return overview;
  };

  const fetchJson = async <T>(host: HostServices, url: string, schema: z.ZodType<T>): Promise<T | null> => {
    let res;
    try {
      res = await host.http.fetch<unknown>(url, { ttlSec: 3600, timeoutMs: 8000, maxBytes: 200_000 });
    } catch (err) {
      if (err instanceof DashError) throw err;
      throw new DashError('upstream', 'Open Library request failed');
    }
    if (res.status === 404) return null;
    if (res.status < 200 || res.status >= 300) throw new DashError('upstream', `Open Library answered ${res.status}`);
    const parsed = schema.safeParse(res.data);
    if (!parsed.success) throw new DashError('upstream', 'Open Library sent an unexpected answer');
    return parsed.data;
  };

  const lookup = async (host: HostServices, isbn: string): Promise<Lookup> => {
    const book = await fetchJson(host, `https://openlibrary.org/isbn/${isbn}.json`, OpenLibraryBook);
    if (!book) throw new DashError('not_found', 'No book found for this ISBN');
    const names: string[] = [];
    for (const a of (book.authors ?? []).slice(0, 2)) {
      if (!AUTHOR_KEY.test(a.key)) continue;
      try {
        const author = await fetchJson(host, `https://openlibrary.org${a.key}.json`, OpenLibraryAuthor);
        const name = cleanText(author?.name, 80);
        if (name) names.push(name);
      } catch (err) {
        host.log.warn('reading: author lookup failed', { err: String(err) });
      }
    }
    const pages = book.number_of_pages;
    return {
      isbn,
      title: cleanText(book.title, 200),
      author: cleanText(names.join(', '), 120),
      pages: typeof pages === 'number' && Number.isInteger(pages) && pages >= 1 && pages <= 100_000 ? pages : null,
    };
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_reading_books (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        total_pages INTEGER NOT NULL,
        current_page INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        rating INTEGER,
        started_on TEXT,
        finished_on TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX m_reading_books_owner ON m_reading_books (owner_id);
      CREATE TABLE m_reading_sessions (
        id TEXT PRIMARY KEY,
        book_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        date TEXT NOT NULL,
        pages INTEGER NOT NULL
      );
      CREATE INDEX m_reading_sessions_owner_date ON m_reading_sessions (owner_id, date);
      CREATE INDEX m_reading_sessions_book ON m_reading_sessions (book_id);`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    jobs: {
      midnight: async ({ host, signal }) => {
        await pushAll(host, signal);
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') pusherOf().forget(instance.id);
      else await pushAll(host);
    },

    routes(r, host) {
      const db = host.store.db;
      const ownedBook = (id: string, userId: string): BookRow => {
        const row = db.get<BookRow>(`SELECT ${BOOK_COLS} FROM m_reading_books WHERE id = ? AND owner_id = ?`, [id, userId]);
        if (!row) throw new DashError('not_found', 'Not found');
        return row;
      };
      const invalid = (msg: string): never => {
        throw new DashError('invalid', msg);
      };

      r.get('/overview', { level: 'view', instance: 'optional' }, async (req) =>
        overviewOf(host, req.user.id, await zoneOf(host, req.user.id), goalOf(req.instance)),
      );

      r.post('/books', { level: 'edit', body: NewBook, instance: 'optional' }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const today = localDate(host.now(), zone);
        const b = req.body;
        const done = b.status === 'finished';
        db.run(
          'INSERT INTO m_reading_books (id, owner_id, title, author, total_pages, current_page, status, rating, started_on, finished_on, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)',
          [
            newId(host.now()),
            req.user.id,
            b.title,
            b.author,
            b.totalPages,
            done ? b.totalPages : 0,
            b.status,
            b.status === 'reading' || done ? today : null,
            done ? today : null,
            host.now().toISOString(),
          ],
        );
        return afterWrite(host, req.user.id, zone, goalOf(req.instance));
      });

      r.patch('/books/:id', { level: 'edit', body: PatchBook, instance: 'optional' }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const row = ownedBook(req.params['id'] ?? '', req.user.id);
        const result = applyPatch(toView(row), req.body, localDate(host.now(), zone));
        if (typeof result === 'string') return invalid(result);
        db.run(
          'UPDATE m_reading_books SET title = ?, author = ?, total_pages = ?, current_page = ?, status = ?, rating = ?, started_on = ?, finished_on = ?, updated_at = ? WHERE id = ?',
          [
            result.title,
            result.author,
            result.totalPages,
            result.currentPage,
            result.status,
            result.rating,
            result.startedOn,
            result.finishedOn,
            host.now().toISOString(),
            row.id,
          ],
        );
        return afterWrite(host, req.user.id, zone, goalOf(req.instance));
      });

      r.delete('/books/:id', { level: 'edit' }, async (req) => {
        const row = ownedBook(req.params['id'] ?? '', req.user.id);
        db.transaction(() => {
          db.run('DELETE FROM m_reading_sessions WHERE book_id = ?', [row.id]);
          db.run('DELETE FROM m_reading_books WHERE id = ?', [row.id]);
        });
        try {
          await pushAll(host);
        } catch (err) {
          host.log.error('reading: refreshing snapshots failed', { err: String(err) });
        }
        return undefined;
      });

      r.post('/books/:id/sessions', { level: 'edit', body: NewSession, instance: 'optional' }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const today = localDate(host.now(), zone);
        const row = ownedBook(req.params['id'] ?? '', req.user.id);
        const date = req.body.date ?? today;
        if (!isDate(date)) return invalid('date is not a calendar date');
        const back = dayDiff(today, date);
        if (back < 0 || back > MAX_BACK_DAYS) return invalid('a session must be for today or the past year');
        if (row.status !== 'want' && row.status !== 'reading') return invalid('only a book you want to read or are reading takes sessions');
        const pages = Math.min(req.body.pages, row.total_pages - row.current_page);
        if (pages < 1) return invalid('the book is already on its last page');
        const current = row.current_page + pages;
        const done = current >= row.total_pages;
        db.transaction(() => {
          db.run('INSERT INTO m_reading_sessions (id, book_id, owner_id, date, pages) VALUES (?, ?, ?, ?, ?)', [
            newId(host.now()),
            row.id,
            req.user.id,
            date,
            pages,
          ]);
          db.run(
            'UPDATE m_reading_books SET current_page = ?, status = ?, started_on = CASE WHEN started_on IS NULL OR started_on > ? THEN ? ELSE started_on END, finished_on = ?, updated_at = ? WHERE id = ?',
            [current, done ? 'finished' : 'reading', date, date, done ? date : null, host.now().toISOString(), row.id],
          );
        });
        return afterWrite(host, req.user.id, zone, goalOf(req.instance));
      });

      // Takes back the most recent session of a book: the page goes back, a finished book is being read again.
      r.post('/books/:id/sessions/undo', { level: 'edit', instance: 'optional' }, async (req) => {
        const zone = await zoneOf(host, req.user.id);
        const row = ownedBook(req.params['id'] ?? '', req.user.id);
        const last = db.get<{ id: string; pages: number }>(
          'SELECT id, pages FROM m_reading_sessions WHERE book_id = ? AND owner_id = ? ORDER BY rowid DESC LIMIT 1',
          [row.id, req.user.id],
        );
        if (!last) return invalid('this book has no session to undo');
        db.transaction(() => {
          db.run('DELETE FROM m_reading_sessions WHERE id = ?', [last.id]);
          db.run('UPDATE m_reading_books SET current_page = ?, status = ?, finished_on = NULL, updated_at = ? WHERE id = ?', [
            Math.max(0, row.current_page - last.pages),
            row.status === 'finished' ? 'reading' : row.status,
            host.now().toISOString(),
            row.id,
          ]);
        });
        return afterWrite(host, req.user.id, zone, goalOf(req.instance));
      });

      // Edit level: it spends an outbound request. Suggests title/author/pages only; nothing is saved.
      r.get('/lookup', { level: 'edit', query: LookupQuery }, async (req) => {
        const isbn = normalizeIsbn(req.query.isbn);
        if (!isbn) return invalid('not a valid ISBN-10 or ISBN-13');
        return lookup(host, isbn);
      });
    },
  });
}

export default createServer();
