const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** Icons the shell itself draws (phone tab bar). A theme's own icon of the same name replaces them. */
const SHELL_ICONS: Record<string, string> = {
  home: svg('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-6h4v6"/>'),
  more: svg('<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>'),
};

export const shellIcon = (name: string): string | undefined => (Object.hasOwn(SHELL_ICONS, name) ? SHELL_ICONS[name] : undefined);
