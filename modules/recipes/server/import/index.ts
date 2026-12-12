import { DashError, type HostServices } from '@dash/contract';
import { IMAGE_ROUTE } from '../recipes.js';
import { cleanText, safeHttpUrl } from './clean.js';
import { fetchPage } from './fetch.js';
import { storeRecipeImage } from './images.js';
import { mapRecipe, recipeFromJsonLd, type Draft } from './jsonld.js';
import { scanHtml } from './microdata.js';

export { parseIsoDuration } from './duration.js';

export interface Extracted {
  draft: Draft;
  imageSrc: string | null;
  keywords: string[];
  warnings: string[];
}

/** Pure: a page's HTML to a recipe draft. JSON-LD first, then microdata, then only the title and `og:image`. Never throws on bad markup. */
export function extractRecipe(html: string, baseUrl: string): Extracted {
  try {
    return extract(html, baseUrl);
  } catch {
    return { draft: {}, imageSrc: null, keywords: [], warnings: ['parse-error'] };
  }
}

function extract(html: string, baseUrl: string): Extracted {
  const scan = scanHtml(html);
  const { recipe: ld, warnings } = recipeFromJsonLd(scan.ldBlocks);
  const recipe = ld ?? scan.microdataRecipe;
  const mapped = recipe ? mapRecipe(recipe, baseUrl) : { draft: {} as Draft, imageSrc: null, keywords: [] as string[] };
  const draft = mapped.draft;
  if (!recipe) warnings.push('no-structured-data');
  if (!draft.title) {
    const fallback = cleanText(scan.og['og:title'] ?? scan.title, 200);
    if (fallback) draft.title = fallback;
  }
  const imageSrc = mapped.imageSrc ?? safeHttpUrl(scan.og['og:image'], baseUrl);
  if (!draft.description && !recipe) {
    const d = cleanText(scan.og['og:description'] ?? '', 5000);
    if (d) draft.description = d;
  }
  return { draft, imageSrc, keywords: mapped.keywords, warnings };
}

export interface ImportResult {
  draft: Draft & { title: string; servings: number; ingredients: NonNullable<Draft['ingredients']>; steps: NonNullable<Draft['steps']>; tagIds: string[]; imageUrl?: string };
  suggestedTags: string[];
  warnings: string[];
}

/** Store keys that track images stored by an import, so a sweep can find ones no recipe ever adopted. */
export const IMPORT_IMAGE_PREFIX = 'import-image:';

/** Fetches `url`, extracts a draft and stores the re-encoded image. Nothing else is persisted. */
export async function importRecipe(host: HostServices, url: string): Promise<ImportResult> {
  const html = await fetchPage(host, url);
  const { draft, imageSrc, keywords, warnings } = extractRecipe(html, url);
  const out: ImportResult['draft'] = {
    ...draft,
    title: draft.title ?? new URL(url).hostname,
    servings: draft.servings ?? 4,
    ingredients: draft.ingredients ?? [],
    steps: draft.steps ?? [],
    tagIds: [],
    sourceUrl: url.length <= 2000 ? url : null,
  };
  if (!draft.servings) warnings.push('servings-defaulted');
  if (imageSrc) {
    try {
      const key = await storeRecipeImage(host, imageSrc);
      await host.store.set(`${IMPORT_IMAGE_PREFIX}${key}`, host.now().getTime());
      out.imageBlob = key;
      out.imageUrl = `${IMAGE_ROUTE}${key}`;
    } catch (err) {
      if (err instanceof DashError && err.code === 'forbidden') warnings.push('image-blocked');
      else warnings.push('image-failed');
    }
  }
  return { draft: out, suggestedTags: keywords, warnings };
}

const SWEEP_AFTER_MS = 24 * 3_600_000;

/** Deletes stored import images older than 24 h that no recipe references (a draft that was never saved). */
export async function sweepImportImages(host: HostServices): Promise<void> {
  const now = host.now().getTime();
  for (const trackKey of await host.store.keys(IMPORT_IMAGE_PREFIX)) {
    const at = await host.store.get<number>(trackKey);
    if (typeof at === 'number' && now - at < SWEEP_AFTER_MS) continue;
    const blob = trackKey.slice(IMPORT_IMAGE_PREFIX.length);
    const used = host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_recipes_recipes WHERE image_blob = ?', [blob]);
    if (!used?.n) await host.store.blob.delete(blob);
    await host.store.delete(trackKey);
  }
}
