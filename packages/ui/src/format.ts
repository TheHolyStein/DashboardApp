export type DateTimeStyle = 'date' | 'dateLong' | 'time' | 'datetime' | 'weekday' | 'weekdayDate';

export interface FormatDateTimeOptions {
  timeZone: string;
  locale?: string | undefined;
  style: DateTimeStyle;
}

const STYLES: Record<DateTimeStyle, Intl.DateTimeFormatOptions> = {
  date: { dateStyle: 'medium' },
  dateLong: { dateStyle: 'long' },
  time: { timeStyle: 'short' },
  datetime: { dateStyle: 'medium', timeStyle: 'short' },
  weekday: { weekday: 'long' },
  weekdayDate: { weekday: 'short', day: 'numeric', month: 'short' },
};

const cache = new Map<string, Intl.DateTimeFormat>();

/** Formats an instant (epoch ms, ISO string or Date) in the given time zone. Invalid input gives "". */
export function formatDateTime(value: number | string | Date, opts: FormatDateTimeOptions): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const key = `${opts.locale ?? ''}|${opts.timeZone}|${opts.style}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(opts.locale, { ...STYLES[opts.style], timeZone: opts.timeZone });
    cache.set(key, f);
  }
  return f.format(d);
}
