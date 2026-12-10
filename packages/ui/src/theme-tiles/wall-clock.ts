export interface WallClock {
  year: number;
  month: number;
  day: number;
  /** 0 = Sunday. */
  weekday: number;
  /** 1 = 1 January. */
  dayOfYear: number;
  /** 0..23. */
  h: number;
  m: number;
  s: number;
  /** The time for assistive technology and plain readouts: `14:05`, or `2:05 PM`. */
  text(hour12: boolean): string;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    const options = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' } as const;
    try {
      f = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
    } catch {
      f = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }); // a stored zone this browser does not know
    }
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall clock and calendar date of an instant in a zone. */
export function wallClock(now: Date, timeZone: string): WallClock {
  const p = Object.fromEntries(formatter(timeZone).formatToParts(now).map((x) => [x.type, Number(x.value)]));
  const [year, month, day, h, m, s] = [p['year'] ?? 0, p['month'] ?? 1, p['day'] ?? 1, (p['hour'] ?? 0) % 24, p['minute'] ?? 0, p['second'] ?? 0];
  const date = Date.UTC(year, month - 1, day);
  const mm = String(m).padStart(2, '0');
  return {
    year, month, day, h, m, s,
    weekday: new Date(date).getUTCDay(),
    dayOfYear: Math.round((date - Date.UTC(year, 0, 1)) / 86_400_000) + 1,
    text: (hour12) => (hour12 ? `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? 'AM' : 'PM'}` : `${String(h).padStart(2, '0')}:${mm}`),
  };
}
