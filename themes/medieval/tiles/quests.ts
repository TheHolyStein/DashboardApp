export type ListId = 'week' | 'month' | 'deadline' | 'shopping' | 'chores';
export const LISTS: readonly ListId[] = ['deadline', 'week', 'month', 'chores', 'shopping'];

export interface Quest {
  id: string;
  title: string;
  list: ListId;
  due: string | null;
  assigneeName: string | null;
  done: boolean;
  version: number;
}
/** The pushed snapshot: shared items only, from the owner's point of view. */
export interface QuestData {
  epoch: string;
  rev: number;
  items: Quest[];
  canEdit: boolean;
}
/** The answer of every items route: all items the caller may see. */
export interface QuestList {
  epoch: string;
  rev: number;
  userId: string;
  items: Array<Omit<Quest, 'assigneeName'> & { assigneeId: string | null }>;
}
export interface QuestSettings { lists: ListId[]; show: 'mine' | 'all'; hideDone: boolean }

/** `title @name`: the first @name is the assignee. */
export function splitAssignee(text: string): { title: string; handle: string | null } {
  const m = /(?:^|\s)@([\p{L}\p{N}_.-]+)/u.exec(text);
  const title = m ? `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}` : text;
  return { title: title.replace(/\s+/g, ' ').trim(), handle: m?.[1]?.toLowerCase() ?? null };
}
