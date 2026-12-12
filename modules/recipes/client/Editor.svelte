<script lang="ts">
  // Create or edit a recipe, or confirm an import draft. Ingredients are typed one per line and read back live.
  import { untrack } from 'svelte';
  import { DashError, type ModuleApi, type Translate } from '@dash/contract';
  import { guessCategory, parseIngredient } from '@dash/module-kit/food';
  import { Button, ConfirmButton, Field, TagChip, TagPicker } from '@dash/ui';
  import IngredientLines from './IngredientLines.svelte';
  import { blobOf, uiTags, type Draft, type LineFields, type Nutrition, type Recipe, type RecipesStore } from './store.svelte.js';

  type Props = {
    api: ModuleApi;
    t: Translate;
    locale: string;
    store: RecipesStore;
    /** `new`, or the id of the recipe to edit. */
    id: string;
    /** An import result to start from (only with `id === 'new'`). */
    draft: { draft: Draft; suggestedTags: string[]; warnings: string[] } | null;
    onsaved: (id: string) => void;
    oncancel: () => void;
  };
  let { api, t, locale, store, id, draft, onsaved, oncancel }: Props = $props();

  type Step = { text: string; section: string | null };
  const start = untrack(() => ({ id, draft }));
  let ready = $state(start.id === 'new');
  let missing = $state(false);
  let version = $state<number | null>(null);
  let title = $state('');
  let description = $state('');
  let servings = $state(4);
  let prepMin = $state('');
  let cookMin = $state('');
  let sourceUrl = $state<string | null>(null);
  let imageBlob = $state<string | null>(null);
  let imageUrl = $state<string | null>(null);
  let baseNutrition = $state<Nutrition>({});
  let kcal = $state('');
  let protein = $state('');
  let carbs = $state('');
  let fat = $state('');
  // One entry per textarea line, identified by a client id so identical lines stay distinct. `known` is what an import or saved
  // recipe carried for that text (valid while the text is unchanged); `corr` are the user's corrections to the parsed split.
  type Line = { uid: number; raw: string; known: Draft['ingredients'][number] | null; corr: Partial<LineFields> };
  let uidSeq = 0;
  let ingLines = $state<Line[]>([]);
  const ingredientsText = $derived(ingLines.map((l) => l.raw).join('\n'));
  /**
   * Re-reads the textarea. A line keeps its identity (uid, section, corrections) by exact text first, duplicates
   * pairing up in order, so inserting or removing a line shifts nothing. A line whose text is new takes over the
   * unmatched old line at its position (so editing keeps the uid and section), but not its corrections: they
   * described the old text.
   */
  function typed(value: string): void {
    const raws = value.split('\n');
    const old = ingLines;
    const taken: boolean[] = [];
    const matched: Array<Line | undefined> = raws.map((raw) => {
      const j = old.findIndex((o, k) => !taken[k] && o.raw === raw);
      if (j < 0) return undefined;
      taken[j] = true;
      return old[j];
    });
    ingLines = raws.map((raw, i) => {
      const same = matched[i];
      if (same) return same;
      const prev = old[i];
      if (prev && !taken[i]) {
        taken[i] = true;
        return { ...prev, raw, corr: {} };
      }
      return { uid: ++uidSeq, raw, known: null, corr: {} };
    });
  }
  let steps = $state<Step[]>([{ text: '', section: null }]);
  let tagIds = $state<string[]>([]);
  let suggested = $state<string[]>(start.draft?.suggestedTags ?? []);
  let busy = $state(false);
  let error = $state('');
  let conflict = $state(false);
  const warnings = $derived(start.draft?.warnings ?? []);

  function warning(w: string): string {
    if (w === 'no-structured-data') return t('module.recipes.warn.none', 'Only the title could be read from that page. Fill in the rest below.');
    if (w === 'image-blocked') return t('module.recipes.warn.imageBlocked', 'The picture was not loaded because its address is not allowed.');
    if (w === 'image-failed') return t('module.recipes.warn.imageFailed', 'The picture could not be loaded.');
    if (w === 'servings-defaulted') return t('module.recipes.warn.servings', 'The page gave no number of servings. Please check it.');
    return t('module.recipes.warn.other', 'Some parts of that page could not be read. Please check the details.');
  }
  const numText = (n: number | null | undefined): string => (typeof n === 'number' ? String(n) : '');
  function fill(d: Draft, v: number | null): void {
    version = v;
    title = d.title;
    description = d.description ?? '';
    servings = d.servings;
    prepMin = numText(d.prepMin);
    cookMin = numText(d.cookMin);
    sourceUrl = d.sourceUrl ?? null;
    imageBlob = d.imageBlob ?? blobOf(d.imageUrl);
    imageUrl = d.imageUrl ?? null;
    baseNutrition = d.nutrition ?? {};
    kcal = numText(d.nutrition?.kcal);
    protein = numText(d.nutrition?.proteinG);
    carbs = numText(d.nutrition?.carbsG);
    fat = numText(d.nutrition?.fatG);
    ingLines = d.ingredients.map((i) => ({ uid: ++uidSeq, raw: i.raw, known: i, corr: {} }));
    steps = d.steps.length > 0 ? d.steps.map((s) => ({ text: s.text, section: s.section ?? null })) : [{ text: '', section: null }];
    tagIds = [...d.tagIds];
    ready = true;
  }

  $effect.pre(() => {
    const { id: rid, draft: imported } = start;
    if (rid === 'new') {
      if (imported) fill(imported.draft, null);
      return;
    }
    api
      .get<Recipe>(`/recipes/${encodeURIComponent(rid)}`)
      .then((r) => fill(r, r.version))
      .catch(() => (missing = true));
  });

  const filled = $derived(ingLines.filter((l) => l.raw.trim() !== ''));
  function fieldsOf(l: Line): LineFields {
    const raw = l.raw.trim();
    const k = l.known !== null && l.known.raw === raw && l.known.qty !== undefined ? l.known : null;
    const p = parseIngredient(raw);
    const base = k
      ? { qty: k.qty ?? null, qtyMax: k.qtyMax ?? null, unit: k.unit ?? null, name: k.name ?? p.name }
      : { qty: p.qty, qtyMax: p.qtyMax, unit: p.unit, name: p.name };
    return { uid: l.uid, raw, ...base, ...l.corr };
  }
  const lineViews = $derived(filled.map(fieldsOf));
  function correct(uid: number, patch: Partial<LineFields>): void {
    const l = ingLines.find((x) => x.uid === uid);
    if (l) l.corr = { ...l.corr, ...patch };
  }

  /** Lines that came with parsed fields, or were corrected, go as structured; typed lines go as text for the server to parse. */
  function ingredientBody(l: Line): Record<string, unknown> {
    const raw = l.raw.trim();
    const k = l.known !== null && l.known.raw === raw ? l.known : null;
    const section = l.known?.section ?? null;
    const structured = Object.keys(l.corr).length > 0 || (k !== null && k.qty !== undefined);
    if (!structured) return { raw, section };
    const f = fieldsOf(l);
    const note = k && k.note !== undefined ? k.note : parseIngredient(raw).note;
    const category = typeof k?.category === 'string' ? k.category : guessCategory(f.name);
    return { raw, section, qty: f.qty, qtyMax: f.qtyMax, unit: f.unit, name: f.name, note, category };
  }

  function move(i: number, by: number): void {
    const j = i + by;
    const next = [...steps];
    const a = next[i];
    const b = next[j];
    if (!a || !b) return;
    next[i] = b;
    next[j] = a;
    steps = next;
  }

  async function adopt(name: string): Promise<void> {
    const tag = await store.createTag(name);
    if (tag && !tagIds.includes(tag.id)) tagIds = [...tagIds, tag.id];
    suggested = suggested.filter((s) => s !== name);
  }
  async function create(name: string): Promise<void> {
    const tag = await store.createTag(name);
    if (tag && !tagIds.includes(tag.id)) tagIds = [...tagIds, tag.id];
  }

  const optNum = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Math.max(0, Number(s)));

  function body(): Record<string, unknown> {
    const nut: Nutrition = { ...baseNutrition };
    for (const [key, text] of [['kcal', kcal], ['proteinG', protein], ['carbsG', carbs], ['fatG', fat]] as const) {
      const n = optNum(text);
      if (n === null) delete nut[key];
      else nut[key] = n;
    }
    return {
      title: title.trim(),
      description: description.trim() === '' ? null : description.trim(),
      servings: Math.min(50, Math.max(1, Math.round(servings) || 1)),
      prepMin: optNum(prepMin) === null ? null : Math.round(optNum(prepMin) as number),
      cookMin: optNum(cookMin) === null ? null : Math.round(optNum(cookMin) as number),
      sourceUrl,
      imageBlob,
      nutrition: Object.keys(nut).length > 0 ? nut : null,
      ingredients: filled.map(ingredientBody),
      steps: steps.filter((s) => s.text.trim() !== '').map((s) => ({ text: s.text.trim(), section: s.section })),
      tagIds,
    };
  }

  // Unsaved changes: the form's payload is compared with the one it started from.
  let baseline = $state<string | null>(null);
  $effect(() => {
    if (ready && baseline === null) untrack(() => (baseline = JSON.stringify(body())));
  });
  const dirty = $derived(baseline !== null && JSON.stringify(body()) !== baseline);

  async function save(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    if (title.trim() === '' || busy) return;
    busy = true;
    error = '';
    conflict = false;
    try {
      const saved =
        version === null
          ? await api.post<Recipe>('/recipes', body())
          : await api.put<Recipe>(`/recipes/${encodeURIComponent(start.id)}`, { ...body(), version });
      onsaved(saved.id);
    } catch (err) {
      if (err instanceof DashError && err.code === 'conflict') conflict = true;
      else error = t('module.recipes.saveFailed', 'Could not save the recipe.');
    } finally {
      busy = false;
    }
  }
</script>

{#if missing}
  <p role="alert">{t('module.recipes.missing', 'This recipe was not found.')}</p>
{:else if !ready}
  <p>{t('module.recipes.loading', 'Loading')}</p>
{:else}
  <form class="editor" onsubmit={save}>
    <h2>{version === null ? t('module.recipes.newRecipe', 'New recipe') : t('module.recipes.editRecipe', 'Edit recipe')}</h2>
    {#each warnings as w (w)}
      <p class="note" role="status">
        {warning(w)}
      </p>
    {/each}
    {#if conflict}
      <p role="alert" class="note">{t('module.recipes.conflict', 'Someone else changed this recipe. Go back to see the latest version.')}</p>
    {/if}
    {#if imageUrl}<img class="hero" src={imageUrl} alt="" />{/if}

    <Field label={t('module.recipes.title', 'Title')}>
      {#snippet children({ describedBy, invalid })}
        <input bind:value={title} required maxlength="200" aria-describedby={describedBy} aria-invalid={invalid} />
      {/snippet}
    </Field>
    <Field label={t('module.recipes.field.description', 'Description')}>
      <textarea bind:value={description} rows="2" maxlength="5000"></textarea>
    </Field>
    <div class="row">
      <Field label={t('module.recipes.servings', 'Servings')}>
        <input type="number" min="1" max="50" bind:value={servings} />
      </Field>
      <Field label={t('module.recipes.prepMin', 'Prep (min)')}>
        <input type="number" min="0" bind:value={prepMin} />
      </Field>
      <Field label={t('module.recipes.cookMin', 'Cook (min)')}>
        <input type="number" min="0" bind:value={cookMin} />
      </Field>
    </div>

    <Field label={t('module.recipes.ingredientLines', 'Ingredients, one per line')} help={t('module.recipes.ingredientHelp', 'For example: 2 EL Olivenöl, 200 g Mehl, Salz nach Geschmack')}>
      {#snippet children({ describedBy })}<textarea value={ingredientsText} oninput={(e) => typed(e.currentTarget.value)} rows="6" aria-describedby={describedBy}></textarea>{/snippet}
    </Field>
    <IngredientLines lines={lineViews} {t} {locale} onedit={correct} />

    <fieldset>
      <legend>{t('module.recipes.steps', 'Steps')}</legend>
      {#each steps as step, i (i)}
        <div class="step">
          <textarea bind:value={step.text} rows="2" aria-label={t('module.recipes.stepN', 'Step {n}', { n: i + 1 })}></textarea>
          <span class="ctl">
            <Button size="icon" aria-label={t('module.recipes.up', 'Move step up')} disabled={i === 0} onclick={() => move(i, -1)}>↑</Button>
            <Button size="icon" aria-label={t('module.recipes.down', 'Move step down')} disabled={i === steps.length - 1} onclick={() => move(i, 1)}>↓</Button>
            <Button size="icon" aria-label={t('module.recipes.removeStep', 'Remove step')} onclick={() => (steps = steps.filter((_, k) => k !== i))}>×</Button>
          </span>
        </div>
      {/each}
      <Button onclick={() => (steps = [...steps, { text: '', section: null }])}>{t('module.recipes.addStep', 'Add step')}</Button>
    </fieldset>

    <fieldset>
      <legend>{t('module.recipes.nutrition', 'Nutrition per serving')}</legend>
      <div class="row">
        <Field label={t('module.recipes.nut.kcal', 'kcal')}><input type="number" min="0" step="any" bind:value={kcal} /></Field>
        <Field label={t('module.recipes.nut.protein', 'Protein')}><input type="number" min="0" step="any" bind:value={protein} /></Field>
        <Field label={t('module.recipes.nut.carbs', 'Carbs')}><input type="number" min="0" step="any" bind:value={carbs} /></Field>
        <Field label={t('module.recipes.nut.fat', 'Fat')}><input type="number" min="0" step="any" bind:value={fat} /></Field>
      </div>
    </fieldset>

    <fieldset>
      <legend>{t('module.recipes.tags', 'Tags')}</legend>
      <TagPicker tags={uiTags(store.tags)} selected={tagIds} mode="pick" oncreate={(n) => void create(n)} onchange={(ids) => (tagIds = ids)} />
      {#if suggested.length > 0}
        <p class="sug">
          {t('module.recipes.suggested', 'Suggested')}
          {#each suggested as name (name)}
            <button type="button" class="sugbtn" onclick={() => void adopt(name)}><TagChip {name} color="currentColor" /></button>
          {/each}
        </p>
      {/if}
    </fieldset>

    {#if error}<p role="alert" class="note">{error}</p>{/if}
    <div class="row actions">
      <Button type="submit" variant="primary" {busy} data-edit>{t('module.recipes.save', 'Save')}</Button>
      {#if dirty}
        <ConfirmButton variant="ghost" label={t('module.recipes.cancel', 'Cancel')} confirmLabel={t('module.recipes.discard', 'Discard changes?')} onconfirm={oncancel} />
      {:else}
        <Button onclick={oncancel}>{t('module.recipes.cancel', 'Cancel')}</Button>
      {/if}
    </div>
  </form>
{/if}

<style>
  .editor { display: grid; gap: 0.5rem; max-width: 46rem; }
  h2 { margin: 0; }
  .hero { max-width: 100%; max-height: 12rem; object-fit: cover; border-radius: var(--db-radius, 8px); }
  .row { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  .row :global(.field) { flex: 1 1 7rem; }
  input, textarea { font: inherit; padding: 0.4rem 0.7rem; min-height: 44px; border-radius: var(--db-radius, 8px); border: var(--db-border, 1px solid #c9ced6); background: var(--db-surface, #fff); color: var(--db-fg, #15181d); width: 100%; box-sizing: border-box; }
  fieldset { border: var(--db-border, 1px solid #c9ced6); border-radius: var(--db-radius, 8px); display: grid; gap: 0.5rem; }
  .step { display: flex; gap: 0.4rem; align-items: start; }
  .ctl { display: flex; gap: 0.2rem; }
  .sug { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; margin: 0; }
  .sugbtn { background: transparent; border: 0; padding: 0; cursor: pointer; min-height: 44px; }
  .note { margin: 0; padding-left: 0.5em; border-left: 3px solid var(--db-accent); }
  @media (max-width: 640px) { .step { flex-direction: column; } }
</style>
