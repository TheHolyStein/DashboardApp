import { normalizeUnit, type Unit } from './units.js';

export interface ParsedIngredient {
  qty: number | null;
  qtyMax: number | null;
  unit: Unit | null;
  name: string;
  note: string | null;
  raw: string;
}

const FRACTIONS: Record<string, number> = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8 };
const FRAC_CLASS = Object.keys(FRACTIONS).join('');
// One quantity: "1 1/2", "1 ½", "½", "1/2", "1,5", "1.5", "2".
const NUM = `(?:\\d+(?:[.,]\\d+)?\\s*[${FRAC_CLASS}]|\\d+\\s+\\d+/\\d+|\\d+/\\d+|[${FRAC_CLASS}]|\\d+(?:[.,]\\d+)?)`;
const QTY_RE = new RegExp(`^(${NUM})(?:\\s*(?:-|–|—|to|bis)\\s*(${NUM}))?(?=\\s|$|[a-zA-ZäöüÄÖÜ])`, 'i');

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function toNumber(s: string): number {
  const t = s.trim();
  const frac = [...t].find((c) => c in FRACTIONS);
  if (frac) {
    const whole = t.replace(frac, '').trim();
    return round((whole ? Number(whole.replace(',', '.')) : 0) + (FRACTIONS[frac] as number));
  }
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) return round(Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]));
  const slash = /^(\d+)\/(\d+)$/.exec(t);
  if (slash) return round(Number(slash[1]) / Number(slash[2]));
  return Number(t.replace(',', '.'));
}

/** Splits one ingredient line into quantity (or range), unit, name and note. Lines without a leading number keep qty null. */
export function parseIngredient(line: string): ParsedIngredient {
  const raw = line.trim().replace(/\s+/g, ' ');
  let rest = raw;
  let qty: number | null = null;
  let qtyMax: number | null = null;
  let unit: Unit | null = null;

  const m = QTY_RE.exec(rest);
  if (m) {
    qty = toNumber(m[1] as string);
    if (m[2]) {
      const hi = toNumber(m[2]);
      if (hi > qty) qtyMax = hi;
    }
    rest = rest.slice(m[0].length).trim();
    const word = /^(\S+)\s*(.*)$/.exec(rest);
    if (word) {
      const u = normalizeUnit(word[1] as string);
      if (u) {
        unit = u;
        rest = (word[2] as string).trim();
      }
    }
    rest = rest.replace(/^of\s+/i, '');
  }

  let note: string | null = null;
  const comma = rest.indexOf(',');
  if (comma >= 0) {
    note = rest.slice(comma + 1).trim() || null;
    rest = rest.slice(0, comma).trim();
  }
  const paren = /\(([^)]*)\)/.exec(rest);
  if (paren) {
    const inner = (paren[1] as string).trim();
    note = note ? `${inner}, ${note}` : inner || null;
    rest = rest.replace(paren[0], '').replace(/\s+/g, ' ').trim();
  }
  return { qty, qtyMax, unit, name: rest, note, raw };
}

/** Multiplies a quantity; null (to taste, unquantified) stays null. */
export function scale(qty: number | null, factor: number): number | null {
  return qty === null ? null : round(qty * factor);
}
