import type { Condition } from '@dash/ui/theme-tiles';

/** One weather drawing: a wash of colour that slips past the line, and the pen lines. Paths are in a 100 x 80 box. */
export interface Sketch {
  /** `honey` for sun and lightning, `rain` for water, `cloud` for the grey-white of a cloud. */
  washes: Array<{ d: string; tone: 'honey' | 'rain' | 'cloud' }>;
  lines: string[];
}

const CLOUD_WASH = 'M23 58C11 58 9 43 21 40C22 27 40 22 48 33C55 26 72 30 72 44C84 44 86 59 73 59Z';
const CLOUD = 'M21 56C9 56 8 41 20 38C21 25 39 20 47 31C54 24 70 28 70 42C82 42 84 57 71 57Z';

export const SUN: Sketch = {
  washes: [{ d: 'M50 17C61 15 70 24 69 36C68 48 57 55 46 52C35 49 31 38 34 28C37 21 43 18 50 17Z', tone: 'honey' }],
  lines: [
    'M48 16C60 14 68 23 67 34C66 46 56 53 45 50C35 47 30 37 33 27C36 20 41 17 48 16',
    'M50 4C50 7 51 9 50 11M50 61C51 64 50 66 50 69M17 34C20 33 23 34 26 33M74 33C77 34 80 33 83 34M26 12C28 14 30 16 32 18M70 52C72 54 74 56 76 58M74 18C72 20 70 22 68 24M30 50C28 52 26 54 24 56',
  ],
};

export const SKETCHES: Record<Condition | 'wind', Sketch> = {
  clear: SUN,
  cloudy: { washes: [{ d: CLOUD_WASH, tone: 'cloud' }], lines: [CLOUD, 'M28 64C40 66 56 65 68 63M36 70C44 71 54 70 60 69'] },
  drizzle: {
    washes: [{ d: CLOUD_WASH, tone: 'cloud' }],
    lines: [CLOUD, 'M30 64L28 68M44 66L42 70M58 64L56 68'],
  },
  rain: {
    washes: [{ d: CLOUD_WASH, tone: 'cloud' }, { d: 'M26 62C32 62 32 70 27 70C23 70 23 64 26 62ZM44 64C50 64 50 72 45 72C41 72 41 66 44 64ZM60 62C66 62 66 70 61 70C57 70 57 64 60 62Z', tone: 'rain' }],
    lines: [CLOUD, 'M28 62L24 72M38 64L34 74M48 62L44 72M58 64L54 74M68 62L64 72'],
  },
  snow: {
    washes: [{ d: CLOUD_WASH, tone: 'cloud' }],
    lines: [CLOUD, 'M28 62v8M24 66h8M25.5 63.5l5 5M30.5 63.5l-5 5M48 64v8M44 68h8M45.5 65.5l5 5M50.5 65.5l-5 5M66 62v8M62 66h8M63.5 63.5l5 5M68.5 63.5l-5 5'],
  },
  storm: {
    washes: [{ d: CLOUD_WASH, tone: 'cloud' }, { d: 'M46 56L36 69L45 68L40 79L55 63L46 64L52 56Z', tone: 'honey' }],
    lines: [CLOUD, 'M46 56L36 69L45 68L40 79L55 63L46 64L52 56', 'M22 62L19 70M68 62L65 70'],
  },
  fog: {
    washes: [{ d: 'M18 30C30 20 52 22 62 30C74 28 82 36 80 42L16 42C12 36 14 33 18 30Z', tone: 'cloud' }],
    lines: ['M18 30C30 21 52 22 62 30C74 28 82 36 80 42', 'M12 50C30 46 48 54 70 49C78 47 84 48 88 50', 'M20 58C38 54 52 62 74 57', 'M14 66C30 63 44 69 60 66'],
  },
  wind: {
    washes: [],
    lines: ['M10 28C28 26 52 28 66 24C76 21 82 12 74 9C68 7 62 13 66 18', 'M10 44C34 42 58 46 76 42C86 40 90 50 82 53C75 55 70 50 74 46', 'M16 60C34 59 50 62 62 58C68 56 70 64 64 66', 'M24 12C30 10 38 11 42 9'],
  },
};
