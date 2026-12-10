const PARTS: ReadonlyArray<[number, string]> = [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

/** Roman numeral for 0..59; zero is "N" (nulla), as medieval computists wrote it. */
export function toRoman(n: number): string {
  if (n === 0) return 'N';
  let rest = n;
  let out = '';
  for (const [value, sign] of PARTS) {
    while (rest >= value) {
      out += sign;
      rest -= value;
    }
  }
  return out;
}

export const HOURS: readonly string[] = Array.from({ length: 12 }, (_, i) => toRoman(i === 0 ? 12 : i));
