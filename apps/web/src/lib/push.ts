// Web Push on this device: permission, the browser subscription and the server's settings and device list.
// No runes here; Push.svelte keeps the state. Everything the browser provides arrives through `PushEnv`, so tests need no browser.
import { z } from 'zod';
import { api } from './api.js';

export type Level = 'info' | 'warn' | 'critical';
export type Support = 'ok' | 'unsupported' | 'ios-install';
export type PermissionState = 'default' | 'granted' | 'denied';
export type EnableResult = 'enabled' | 'denied' | 'dismissed' | 'failed';

export const PushDevice = z.object({ id: z.string(), ua: z.string().nullable(), createdAt: z.string(), lastOkAt: z.string().nullable() });
export const PushSettings = z.object({ minLevel: z.enum(['info', 'warn', 'critical']), devices: z.array(PushDevice) });
export type PushDeviceT = z.infer<typeof PushDevice>;
export type PushSettingsT = z.infer<typeof PushSettings>;
const PushKey = z.object({ publicKey: z.string() });
const Created = z.object({ id: z.string() });

export const DEVICE_KEY = 'dash.push.device';

export interface SubscriptionLike {
  toJSON(): { endpoint?: string; keys?: Record<string, string> };
  unsubscribe(): Promise<boolean>;
  options?: { applicationServerKey?: ArrayBuffer | null };
}
export interface RegistrationLike {
  pushManager: {
    getSubscription(): Promise<SubscriptionLike | null>;
    subscribe(o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }): Promise<SubscriptionLike>;
  };
}

/** What the browser offers; `browserEnv()` is the real one. */
export interface PushEnv {
  hasPush(): boolean;
  isIos(): boolean;
  isStandalone(): boolean;
  permission(): PermissionState;
  requestPermission(): Promise<PermissionState>;
  registration(): Promise<RegistrationLike>;
  storage: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
}

export interface PushApi {
  get<T>(path: string, schema?: z.ZodType<T>): Promise<T>;
  post<T>(path: string, body?: unknown, schema?: z.ZodType<T>): Promise<T>;
  put<T>(path: string, body?: unknown, schema?: z.ZodType<T>): Promise<T>;
  delete<T>(path: string, schema?: z.ZodType<T>): Promise<T>;
}

export function browserEnv(): PushEnv {
  return {
    hasPush: () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window,
    isIos: () => {
      const ua = navigator.userAgent;
      // iPadOS reports itself as a Mac with a touch screen.
      return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    },
    isStandalone: () =>
      (navigator as unknown as { standalone?: boolean }).standalone === true ||
      (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches),
    permission: () => (typeof Notification === 'undefined' ? 'default' : (Notification.permission)),
    requestPermission: async () => (await Notification.requestPermission()),
    registration: () => navigator.serviceWorker.ready as unknown as Promise<RegistrationLike>,
    storage: localStorage,
  };
}

/** VAPID public key (base64url) as the bytes `subscribe` wants. */
export function keyBytes(b64url: string): Uint8Array {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function createPush(env: PushEnv, http: PushApi = api) {
  const storedId = (): string | null => env.storage.getItem(DEVICE_KEY);

  async function currentSubscription(): Promise<SubscriptionLike | null> {
    try {
      return await (await env.registration()).pushManager.getSubscription();
    } catch {
      return null;
    }
  }

  return {
    /** `ios-install` when this is an iPhone or iPad where the dashboard is not installed to the home screen yet. */
    support(): Support {
      if (env.hasPush()) return 'ok';
      return env.isIos() && !env.isStandalone() ? 'ios-install' : 'unsupported';
    },
    permission: (): PermissionState => env.permission(),
    thisDeviceId: storedId,
    /** Is this browser subscribed (and allowed to show notifications)? */
    async isEnabled(): Promise<boolean> {
      if (env.permission() !== 'granted') return false;
      return (await currentSubscription()) !== null;
    },
    /** Call from a click handler only: this is where the permission prompt appears. */
    async enable(): Promise<EnableResult> {
      let permission = env.permission();
      if (permission === 'default') permission = await env.requestPermission();
      if (permission === 'denied') return 'denied';
      if (permission !== 'granted') return 'dismissed';
      try {
        const { publicKey } = await http.get('/push/key', PushKey);
        const reg = await env.registration();
        const key = keyBytes(publicKey);
        let sub = await reg.pushManager.getSubscription();
        // The server's key changes after a restore without secret.key: a subscription made with the old one is dead.
        const used = sub?.options?.applicationServerKey;
        if (sub && used && !sameBytes(new Uint8Array(used), key)) {
          await sub.unsubscribe();
          sub = null;
        }
        sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const json = sub.toJSON();
        const { id } = await http.post(
          '/push/subscribe',
          { endpoint: json.endpoint, keys: { p256dh: json.keys?.['p256dh'], auth: json.keys?.['auth'] } },
          Created,
        );
        env.storage.setItem(DEVICE_KEY, id);
        return 'enabled';
      } catch {
        return 'failed';
      }
    },
    /** Removes this device on the server and in the browser. Also what signing out should call (best effort, never throws). */
    async disable(): Promise<void> {
      const id = storedId();
      if (id) {
        try {
          await http.delete(`/push/devices/${encodeURIComponent(id)}`);
        } catch {
          /* gone already, or the server is unreachable: the browser side still goes */
        }
      }
      env.storage.removeItem(DEVICE_KEY);
      const sub = await currentSubscription();
      try {
        await sub?.unsubscribe();
      } catch {
        /* nothing to do */
      }
    },
    loadSettings: (): Promise<PushSettingsT> => http.get('/push/settings', PushSettings),
    setMinLevel: (minLevel: Level): Promise<void> => http.put('/push/settings', { minLevel }),
    async removeDevice(id: string): Promise<void> {
      await http.delete(`/push/devices/${encodeURIComponent(id)}`);
      if (id === storedId()) {
        env.storage.removeItem(DEVICE_KEY);
        try {
          await (await currentSubscription())?.unsubscribe();
        } catch {
          /* nothing to do */
        }
      }
    },
  };
}

export type PushController = ReturnType<typeof createPush>;

let shared: PushController | undefined;
/** The real controller, created on first use. */
export function pushController(): PushController {
  shared ??= createPush(browserEnv());
  return shared;
}

/** Signing out should call this first (while the session still works), so the device stops receiving this user's alerts. */
export function unsubscribeThisDevice(): Promise<void> {
  return pushController().disable();
}
