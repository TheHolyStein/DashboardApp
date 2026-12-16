/** One line of a template or run; `section` rows are headers and cannot be ticked. */
export interface TemplateItem {
  id: string;
  label: string;
  section: boolean;
}

export interface RunItem extends TemplateItem {
  doneBy: string | null;
  doneAt: string | null;
}

export interface TemplateDto {
  id: string;
  name: string;
  icon: string | null;
  items: TemplateItem[];
}

export interface RunDto {
  id: string;
  templateId: string | null;
  name: string;
  startedAt: string;
  startedBy: string;
  items: RunItem[];
}

export interface HistoryDto {
  id: string;
  name: string;
  startedAt: string;
  finishedAt: string;
  durationSec: number;
  done: number;
  total: number;
}

export interface Snapshot {
  templates: TemplateDto[];
  runs: RunDto[];
  history: HistoryDto[];
}

export const HISTORY_LIMIT = 20;
export const MAX_RUNS = 20;
export const MAX_TEMPLATES = 100;
