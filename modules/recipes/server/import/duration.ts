const ISO = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i;

/** ISO-8601 duration ("PT1H15M", "P1DT2H") to whole minutes; anything else (or an empty duration) is null. */
export function parseIsoDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = ISO.exec(value.trim());
  if (!m || (!m[1] && !m[2] && !m[3] && !m[4])) return null;
  const [d, h, min, s] = [m[1], m[2], m[3], m[4]].map((x) => (x ? Number(x) : 0)) as [number, number, number, number];
  const total = Math.round(d * 1440 + h * 60 + min + s / 60);
  return total <= 100_000 ? total : null;
}
