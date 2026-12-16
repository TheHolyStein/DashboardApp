import { DashError, type ModuleApi } from '@dash/contract';
import type { ArchivedDto, CardColor, Dir, KanbanSnapshot } from '../server/model.js';

export type Failure = 'load' | 'invalid' | 'failed';
export interface CardPatch {
  title?: string;
  notes?: string;
  assigneeId?: string | null;
  due?: string | null;
  color?: CardColor | null;
}

const isSnapshot = (v: unknown): v is KanbanSnapshot => typeof v === 'object' && v !== null && Array.isArray((v as KanbanSnapshot).boards);
const enc = encodeURIComponent;

/** Page state: the household snapshot (pushed data or the newest mutation answer) plus the last failure. */
export class KanbanStore {
  snap = $state<KanbanSnapshot | null>(null);
  archived = $state<ArchivedDto[]>([]);
  failure = $state<Failure | null>(null);
  #getApi: () => ModuleApi;
  #seq = 0;
  #applied = 0;
  #retry: (() => Promise<unknown>) | null = null;

  constructor(getApi: () => ModuleApi) {
    this.#getApi = getApi;
  }

  get #api(): ModuleApi {
    return this.#getApi();
  }

  /** A snapshot pushed by the server. */
  push(data: KanbanSnapshot | null): void {
    if (data) this.snap = data;
  }

  async refresh(): Promise<void> {
    const seq = ++this.#seq;
    try {
      const v = await this.#api.get<KanbanSnapshot>('/view');
      this.#take(seq, v);
      if (seq >= this.#applied && this.failure === 'load') this.failure = null;
    } catch {
      this.failure = 'load';
      this.#retry = () => this.refresh();
    }
  }

  #take(seq: number, v: unknown): void {
    const snap = isSnapshot(v) ? v : isSnapshot((v as { snapshot?: unknown } | null)?.snapshot) ? (v as { snapshot: KanbanSnapshot }).snapshot : null;
    if (snap && seq >= this.#applied) {
      this.#applied = seq;
      this.snap = snap;
    }
  }

  /** Runs a write; its answer (a snapshot) replaces the state unless a newer answer is already in. True on success. */
  async mutate(fn: () => Promise<unknown>): Promise<boolean> {
    const seq = ++this.#seq;
    try {
      const v = await fn();
      this.#take(seq, v);
      this.failure = null;
      this.#retry = null;
      return true;
    } catch (err) {
      this.failure = err instanceof DashError && err.code === 'invalid' ? 'invalid' : 'failed';
      this.#retry = () => this.refresh();
      return false;
    }
  }

  async loadArchived(): Promise<void> {
    try {
      const v = await this.#api.get<ArchivedDto[]>('/archived');
      this.archived = Array.isArray(v) ? v : [];
    } catch {
      this.failure = 'load';
    }
  }
  restoreCard(id: string): Promise<boolean> {
    return this.mutate(() => this.#api.post(`/cards/${enc(id)}/restore`));
  }
  async deleteArchived(id: string): Promise<boolean> {
    const ok = await this.mutate(async () => {
      await this.#api.delete(`/cards/${enc(id)}`);
      return this.#api.get('/view');
    });
    return ok;
  }

  retry(): void {
    const r = this.#retry;
    this.failure = null;
    void (r ? r() : this.refresh());
  }

  dismiss(): void {
    this.failure = null;
  }

  createBoard(name: string, columns: string[]): Promise<boolean> {
    return this.mutate(() => this.#api.post('/boards', { name, columns }));
  }
  renameBoard(id: string, name: string): Promise<boolean> {
    return this.mutate(() => this.#api.patch(`/boards/${enc(id)}`, { name }));
  }
  deleteBoard(id: string): Promise<boolean> {
    return this.mutate(async () => {
      await this.#api.delete(`/boards/${enc(id)}`);
      return this.#api.get('/view');
    });
  }
  addColumn(boardId: string, name: string, wip: number | null): Promise<boolean> {
    return this.mutate(() => this.#api.post(`/boards/${enc(boardId)}/columns`, { name, wip }));
  }
  updateColumn(id: string, patch: { name?: string; wip?: number | null }): Promise<boolean> {
    return this.mutate(() => this.#api.patch(`/columns/${enc(id)}`, patch));
  }
  moveColumn(id: string, dir: 'left' | 'right'): Promise<boolean> {
    return this.mutate(() => this.#api.post(`/columns/${enc(id)}/move`, { dir }));
  }
  deleteColumn(id: string): Promise<boolean> {
    return this.mutate(async () => {
      await this.#api.delete(`/columns/${enc(id)}`);
      return this.#api.get('/view');
    });
  }
  addCard(columnId: string, title: string): Promise<boolean> {
    return this.mutate(() => this.#api.post(`/columns/${enc(columnId)}/cards`, { title }));
  }
  updateCard(id: string, patch: CardPatch): Promise<boolean> {
    return this.mutate(() => this.#api.patch(`/cards/${enc(id)}`, patch));
  }
  moveCard(id: string, dir: Dir): Promise<boolean> {
    return this.mutate(() => this.#api.post(`/cards/${enc(id)}/move`, { dir }));
  }
  archiveCard(id: string): Promise<boolean> {
    return this.mutate(() => this.#api.post(`/cards/${enc(id)}/archive`));
  }
  deleteCard(id: string): Promise<boolean> {
    return this.mutate(async () => {
      await this.#api.delete(`/cards/${enc(id)}`);
      return this.#api.get('/view');
    });
  }
}
