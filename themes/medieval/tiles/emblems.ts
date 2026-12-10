import type { Condition } from '@dash/ui/theme-tiles';

const ray = (deg: number): string => {
  const p = (r: number, a: number): string => `${(50 + Math.sin((a * Math.PI) / 180) * r).toFixed(1)} ${(58 - Math.cos((a * Math.PI) / 180) * r).toFixed(1)}`;
  return `M${p(11, deg - 13)}L${p(21, deg)}L${p(11, deg + 13)}z`;
};
const CLOUD = 'M34 62a8 8 0 0 1 2-15.5A12 12 0 0 1 58 43a9.5 9.5 0 0 1 9 19z';
const drop = (x: number, y: number): string => `M${x} ${y}q5 7 0 9.5q-5 -2.5 0 -9.5z`;
const flake = (x: number, y: number): string => `M${x} ${y - 5}l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7-3.7-1.3 3.7-1.3z`;

/** The charge on the shield for each condition: filled outlines in a 100 x 110 field, centred on 50,58. */
export const EMBLEMS: Record<Condition, string> = {
  clear: `M50 49a9 9 0 1 0 .01 0z${Array.from({ length: 12 }, (_, i) => ray(i * 30)).join('')}`,
  cloudy: `${CLOUD}M42 76a5 5 0 0 1 1-10h15a5.5 5.5 0 0 1 1 10z`,
  fog: 'M30 46q10-6 20 0t20 0v5q-10 6-20 0t-20 0zM30 58q10-6 20 0t20 0v5q-10 6-20 0t-20 0zM36 70q7-5 14 0t14 0v5q-7 5-14 0t-14 0z',
  drizzle: `${CLOUD}${drop(42, 67)}${drop(58, 67)}`,
  rain: `${CLOUD}${drop(38, 66)}${drop(50, 70)}${drop(62, 66)}`,
  snow: `${CLOUD}${flake(39, 71)}${flake(50, 77)}${flake(61, 71)}`,
  storm: `${CLOUD}M52 60L41 75H48L44 88L60 70H52L57 60z`,
};
