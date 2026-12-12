/** Props a test can change after mounting (runes are only allowed in `.svelte.ts`). */
export function reactiveProps<T extends object>(initial: T): T {
  const props = $state(initial);
  return props;
}
