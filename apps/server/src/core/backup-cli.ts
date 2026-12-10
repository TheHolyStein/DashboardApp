// `cli backup ...`: nightly backup, retention and failure notice (plan 08). Resolves to the exit code.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- placeholder until the feature lands
export function backupMain(_args: string[], _env: NodeJS.ProcessEnv): Promise<number> {
  return Promise.reject(new Error('not implemented'));
}
