/** Shadow on the dial in degrees from noon (up), 15 an hour; null while the sun is down (before 5, after 21). */
export function shadowAngle(h: number, m: number): number | null {
  const hours = h + m / 60;
  return hours < 5 || hours > 21 ? null : (hours - 12) * 15;
}

/** What is left of the night candle: lit at 18:00, burnt down at 6:00. By day a new one stands ready. */
export function candleLeft(h: number, m: number): number {
  const sinceSix = (h + m / 60 - 18 + 24) % 24;
  return sinceSix > 12 ? 1 : 1 - sinceSix / 12;
}
