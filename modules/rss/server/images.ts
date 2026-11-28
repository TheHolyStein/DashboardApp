import { createHash } from 'node:crypto';
import sharp, { type Sharp } from 'sharp';
import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';

export const MAX_IMAGE_BYTES = 8_000_000;
export const FULL_WIDTH = 1600;
export const THUMB_WIDTH = 480;

/** The format by magic bytes (never by Content-Type or extension). SVG and everything else is refused. */
export function sniffImage(b: Uint8Array): 'jpeg' | 'png' | 'webp' | 'gif' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'gif';
  return null;
}

export const imgKey = (hash: string): string => `img:${hash}`;
export const thumbKey = (hash: string): string => `thumb:${hash}`;

/**
 * Fetches a remote image through `host.http`, verifies and re-encodes it to WebP (full size and thumbnail) and stores both
 * as blobs. Returns the content hash that names them. Throws `DashError('upstream')` for anything that is not a usable image.
 */
export async function storeRemoteImage(host: HostServices, signal: AbortSignal, url: string): Promise<string> {
  const res = await abortable(
    signal,
    host.http.fetch<Uint8Array>(url, { as: 'buffer', maxBytes: MAX_IMAGE_BYTES, rule: 'publicUrl', ttlSec: 3600, timeoutMs: 15_000 }),
  );
  if (res.status !== 200) throw new DashError('upstream', `image answered ${res.status}`);
  const bytes = res.data;
  if (!sniffImage(bytes)) throw new DashError('upstream', 'not a supported image');
  const hash = createHash('sha256').update(bytes).digest('hex');
  // Tracked before the writes, so an abort between them can never leave an untracked blob: housekeeping owns it.
  host.store.db.run(
    'INSERT INTO m_rss_img (hash, used_at) VALUES (?, ?) ON CONFLICT (hash) DO UPDATE SET used_at = excluded.used_at',
    [hash, host.now().toISOString()],
  );
  if ((await abortable(signal, host.store.blob.get(imgKey(hash)))) && (await abortable(signal, host.store.blob.get(thumbKey(hash))))) return hash;
  try {
    const base = (): Sharp => sharp(bytes, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' }).rotate();
    const [full, thumb] = await abortable(
      signal,
      Promise.all([
        base().resize({ width: FULL_WIDTH, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(),
        base().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer(),
      ]),
    );
    await abortable(signal, host.store.blob.put(imgKey(hash), full, 'image/webp'));
    await abortable(signal, host.store.blob.put(thumbKey(hash), thumb, 'image/webp'));
  } catch (err) {
    if (err instanceof DashError) throw err;
    throw new DashError('upstream', 'image could not be decoded');
  }
  return hash;
}
