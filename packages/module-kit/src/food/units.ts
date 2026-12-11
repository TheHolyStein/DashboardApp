export type Unit = 'g' | 'kg' | 'ml' | 'l' | 'tsp' | 'tbsp' | 'cup' | 'piece' | 'pinch' | 'can' | 'clove' | 'bunch';

const ALIASES: Record<Unit, string[]> = {
  g: ['g', 'gr', 'gram', 'grams', 'gramm', 'gramme', 'grammes'],
  kg: ['kg', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramm'],
  ml: ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'],
  l: ['l', 'liter', 'liters', 'litre', 'litres'],
  tsp: ['tsp', 'teaspoon', 'teaspoons', 'tl', 'teelöffel'],
  tbsp: ['tbsp', 'tablespoon', 'tablespoons', 'el', 'esslöffel'],
  cup: ['cup', 'cups', 'tasse', 'tassen'],
  piece: ['piece', 'pieces', 'pc', 'pcs', 'stück', 'stueck', 'stk'],
  pinch: ['pinch', 'pinches', 'prise', 'prisen'],
  can: ['can', 'cans', 'tin', 'tins', 'dose', 'dosen'],
  clove: ['clove', 'cloves', 'zehe', 'zehen'],
  bunch: ['bunch', 'bunches', 'bund'],
};

const LOOKUP = new Map<string, Unit>();
for (const [unit, names] of Object.entries(ALIASES) as Array<[Unit, string[]]>) for (const n of names) LOOKUP.set(n, unit);

/** Maps an English or German unit word to a canonical unit, or null when it is not a known unit. */
export function normalizeUnit(s: string): Unit | null {
  return LOOKUP.get(s.trim().toLowerCase().replace(/\.$/, '')) ?? null;
}

export type UnitFamily = 'mass' | 'volume' | Unit;

/** Units that can be added together share a family; g/kg and ml/l. Every other unit is its own family. */
export function unitFamily(unit: Unit | null): UnitFamily | 'none' {
  if (unit === null) return 'none';
  if (unit === 'g' || unit === 'kg') return 'mass';
  if (unit === 'ml' || unit === 'l') return 'volume';
  return unit;
}
