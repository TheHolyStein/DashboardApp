export type FoodCategory = 'produce' | 'dairy' | 'meat' | 'bakery' | 'pantry' | 'frozen' | 'spices' | 'drinks' | 'other';

// Irregular and regular plurals, English and German, mapped to the singular.
const PLURALS: Record<string, string> = {
  eier: 'ei', tomatoes: 'tomato', potatoes: 'potato', leaves: 'leaf', loaves: 'loaf', knives: 'knife', berries: 'berry',
  zwiebeln: 'zwiebel', kartoffeln: 'kartoffel', tomaten: 'tomate', karotten: 'karotte', möhren: 'möhre', äpfel: 'apfel',
  eggs: 'egg', onions: 'onion', carrots: 'carrot', apples: 'apple', cloves: 'clove', lemons: 'lemon', limes: 'lime',
  paprikas: 'paprika', gurken: 'gurke', eiern: 'ei',
};

/** Lower-cases, trims, collapses whitespace and singularises known plurals (last word only). */
export function normalizeName(name: string): string {
  const words = name.trim().toLowerCase().replace(/\s+/g, ' ').split(' ');
  const last = words.length - 1;
  const w = words[last] ?? '';
  words[last] = PLURALS[w] ?? w;
  return words.join(' ');
}

const RULES: Array<[FoodCategory, string[]]> = [
  ['frozen', ['frozen', 'tiefkühl', 'ice cream', 'eis ']],
  ['spices', ['salt', 'salz', 'pepper', 'pfeffer', 'paprika', 'cumin', 'kreuzkümmel', 'cinnamon', 'zimt', 'oregano', 'thyme', 'thymian', 'basil', 'basilikum', 'nutmeg', 'muskat', 'curry', 'chili', 'vanill', 'spice', 'gewürz', 'turmeric', 'kurkuma']],
  ['dairy', ['milk', 'milch', 'cheese', 'käse', 'butter', 'yogurt', 'joghurt', 'yoghurt', 'cream', 'sahne', 'quark', 'egg', 'ei', 'mozzarella', 'parmesan', 'feta']],
  ['meat', ['chicken', 'hähnchen', 'hühnchen', 'beef', 'rind', 'pork', 'schwein', 'bacon', 'speck', 'ham', 'schinken', 'sausage', 'wurst', 'fish', 'fisch', 'salmon', 'lachs', 'tuna', 'thunfisch', 'mince', 'hack', 'lamb', 'lamm', 'turkey', 'pute', 'shrimp', 'prawn', 'garnele']],
  ['bakery', ['bread', 'brot', 'brötchen', 'bun', 'roll', 'baguette', 'tortilla', 'toast', 'croissant']],
  ['drinks', ['water', 'wasser', 'juice', 'saft', 'wine', 'wein', 'beer', 'bier', 'coffee', 'kaffee', 'tea', 'tee', 'cola', 'soda']],
  ['produce', ['tomat', 'onion', 'zwiebel', 'garlic', 'knoblauch', 'potato', 'kartoffel', 'carrot', 'karotte', 'möhre', 'apple', 'apfel', 'lemon', 'zitrone', 'lime', 'banana', 'banane', 'lettuce', 'salat', 'spinach', 'spinat', 'cucumber', 'gurke', 'pepper', 'paprika', 'zucchini', 'broccoli', 'brokkoli', 'mushroom', 'pilz', 'champignon', 'ginger', 'ingwer', 'parsley', 'petersilie', 'herb', 'kräuter', 'berry', 'beere', 'orange', 'avocado', 'cabbage', 'kohl', 'leek', 'lauch', 'celery', 'sellerie', 'pumpkin', 'kürbis', 'fruit', 'obst', 'gemüse', 'vegetable']],
  ['pantry', ['flour', 'mehl', 'sugar', 'zucker', 'rice', 'reis', 'pasta', 'nudel', 'spaghetti', 'oil', 'öl', 'vinegar', 'essig', 'oat', 'haferflocken', 'bean', 'bohne', 'lentil', 'linse', 'chickpea', 'kichererbse', 'honey', 'honig', 'stock', 'brühe', 'broth', 'sauce', 'soße', 'yeast', 'hefe', 'baking', 'backpulver', 'nut', 'nuss', 'canned', 'chocolate', 'schokolade', 'noodle', 'couscous', 'semolina', 'grieß']],
];

/** Best-effort supermarket section; short tokens (`ei`, `ham`) only match whole words. */
export function guessCategory(name: string): FoodCategory {
  const n = normalizeName(name);
  const words = n.split(/[^a-zäöüß]+/).filter(Boolean);
  for (const [cat, keys] of RULES) {
    for (const k of keys) {
      if (k.length <= 3 ? words.includes(k) : n.includes(k)) return cat;
    }
  }
  return 'other';
}
