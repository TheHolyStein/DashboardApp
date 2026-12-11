/** A revoked module grant takes effect on screen at once: refresh who I am (grants), then reload the pages. */
export interface RevocationDeps {
  stream: { on(type: 'revoked', fn: (e: { type: 'revoked'; moduleId: string }) => void): () => void };
  session: { refresh(): Promise<void> };
  pages: { reload(): Promise<void> };
}

export function watchRevocations(deps: RevocationDeps): () => void {
  let running: Promise<void> | null = null;
  let again = false;
  const run = async (): Promise<void> => {
    try {
      await deps.session.refresh();
      await deps.pages.reload();
    } catch {
      /* offline or signed out: the next load or event retries */
    }
    if (again) {
      again = false;
      await run();
    }
  };
  return deps.stream.on('revoked', () => {
    if (running) {
      again = true;
      return;
    }
    running = run().finally(() => {
      running = null;
    });
  });
}
