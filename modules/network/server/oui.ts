import { OUI_DATA } from './oui-data.js';

const table = new Map<string, string>();
for (const line of OUI_DATA.split('\n')) {
  const m = /^([0-9A-F]{6}) (.+)$/.exec(line.trim());
  if (m?.[1] && m[2]) table.set(m[1], m[2]);
}

export const ouiCount = (): number => table.size;

const MAC_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;

/** Lower-case colon form, or null when `mac` is not a MAC address. */
export function normalizeMac(mac: string): string | null {
  const m = mac.trim().toLowerCase().replace(/-/g, ':');
  return MAC_RE.test(m) ? m : null;
}

export function vendorOf(mac: string): string | null {
  const n = normalizeMac(mac);
  return n ? (table.get(n.slice(0, 8).replace(/:/g, '').toUpperCase()) ?? null) : null;
}

/** A locally administered MAC (second-least-significant bit of the first byte): what phones use for private addresses. */
export function isRandomMac(mac: string): boolean {
  const n = normalizeMac(mac);
  return n ? (Number.parseInt(n.slice(0, 2), 16) & 0x2) !== 0 : false;
}
