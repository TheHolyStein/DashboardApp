// No internet -> modules that need it show "offline since ..." instead of failing one by one; back online ->
// their overdue jobs re-run spread over a minute. The flag is `deps.offline` (also read by snapshots and Web Push).
import type { FeatureDeps } from '../features.js';
import type { Link } from './registry.js';

export function offlineQuietLink(
  deps: Pick<FeatureDeps, 'offline' | 'scheduler' | 'snapshots' | 'stream' | 'modules'>,
): Link {
  /** Clients see the flag change without waiting for the next snapshot: resend what depends on it. */
  const resend = (): void => {
    for (const mod of deps.modules) {
      if (mod.failed !== undefined || !deps.snapshots.needsInternet(mod.id)) continue;
      for (const row of deps.snapshots.ofModule(mod.id)) deps.stream.sendSnapshot(mod.id, row.instanceId, row);
    }
  };
  return {
    id: 'offline-quiet',
    name: 'Quiet when offline',
    description:
      'While the internet is down, tiles that need it say "offline since ..." instead of failing. When it is back, their updates run again spread over a minute.',
    needs: ['network'],
    defaultOn: true,
    on: {
      'net.connectivity.changed': ({ online, since }) => {
        if (!online) {
          deps.offline.set(since);
          resend();
        } else if (deps.offline.since() !== null) {
          deps.offline.set(null);
          resend();
          deps.scheduler.recover();
        }
      },
    },
    // Switched off (or its module removed) while offline: do not leave the tiles in the offline state.
    changed(_ctx, active) {
      if (active || deps.offline.since() === null) return;
      deps.offline.set(null);
      resend();
    },
  };
}
