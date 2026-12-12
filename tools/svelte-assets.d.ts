// Asset imports resolved by Vite in the real build; svelte-check (tools/tsconfig.svelte.json) only needs the types.
declare module '*.webp' {
  const url: string;
  export default url;
}
declare module '*.css';
