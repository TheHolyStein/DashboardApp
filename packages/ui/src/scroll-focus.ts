/**
 * Svelte action for a box with `overflow: auto`: while its content overflows it becomes keyboard focusable
 * (tabindex 0, a labelled region) so a keyboard user can scroll it; when everything fits it is left out of the tab order.
 */
export function scrollFocus(node: HTMLElement, label: string): { update(next: string): void; destroy(): void } {
  let name = label;
  const sync = (): void => {
    const overflows = node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
    if (overflows) {
      node.tabIndex = 0;
      node.setAttribute('role', 'region');
      node.setAttribute('aria-label', name);
    } else {
      node.removeAttribute('tabindex');
      node.removeAttribute('role');
      node.removeAttribute('aria-label');
    }
  };
  sync();
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
  resize?.observe(node);
  const watch = (): void => {
    if (!resize) return;
    resize.disconnect();
    resize.observe(node);
    for (const child of node.children) resize.observe(child);
  };
  watch();
  const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
    watch();
    sync();
  });
  mutations?.observe(node, { childList: true, subtree: true, characterData: true });
  return {
    update(next: string): void {
      name = next;
      sync();
    },
    destroy(): void {
      resize?.disconnect();
      mutations?.disconnect();
    },
  };
}
