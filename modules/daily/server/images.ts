import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';

/** Decoded-pixel cap: 8 MB of compressed input must not balloon to hundreds of MB in memory. */
export const MAX_PIXELS = 40_000_000;
export const MAX_BYTES = 8_000_000;
export const FULL_WIDTH = 1600;
export const THUMB_WIDTH = 480;
export const IMAGE_TYPE = 'image/webp';
export const blobKey = (hash: string): string => `img:${hash}`;
export const HASH_RE = /^[0-9a-f]{64}$/;

const startsWith = (b: Uint8Array, sig: number[], at = 0): boolean => sig.every((v, i) => b[at + i] === v);

/** True for JPEG, PNG, GIF and WebP by magic bytes only. SVG, HTML and everything else is refused. */
export function isRasterImage(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (startsWith(b, [0xff, 0xd8, 0xff])) return true;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return true;
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38]) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return true;
  return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
}

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** Decodes untrusted bytes and re-encodes them (metadata dropped) as WebP no wider than `width`. */
export async function toWebp(input: Uint8Array, width: number, maxPixels = MAX_PIXELS): Promise<Buffer> {
  if (!isRasterImage(input)) throw new DashError('upstream', 'remote file is not a supported image');
  try {
    return await sharp(input, { limitInputPixels: maxPixels, failOn: 'error' })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new DashError('upstream', 'remote image could not be decoded');
  }
}

export interface StoredImage {
  imageHash: string;
  thumbHash: string;
}

/** Fetches `url` through host.http, sanitises it and stores the full and the thumbnail blob. Never exposes the URL. */
export async function ingestImage(host: HostServices, signal: AbortSignal, url: string, maxPixels = MAX_PIXELS): Promise<StoredImage> {
  const res = await abortable(signal, host.http.fetch<Uint8Array>(url, { as: 'buffer', maxBytes: MAX_BYTES, timeoutMs: 20_000 }));
  if (res.status !== 200) throw new DashError('upstream', `image answered ${res.status}`);
  const raw = res.data;
  if (!(raw instanceof Uint8Array) || raw.length === 0 || raw.length > MAX_BYTES) {
    throw new DashError('upstream', 'image body is empty or too large');
  }
  const full = await abortable(signal, toWebp(raw, FULL_WIDTH, maxPixels));
  const thumb = await abortable(signal, toWebp(full, THUMB_WIDTH));
  const imageHash = sha256(full);
  const thumbHash = sha256(thumb);
  // Tracked before the write, so a failure between the two can never leave an untracked blob: the sweep owns it.
  for (const [hash, data] of [[imageHash, full], [thumbHash, thumb]] as const) {
    host.store.db.run('INSERT OR IGNORE INTO m_daily_blobs (hash, unref_since) VALUES (?, NULL)', [hash]);
    await host.store.blob.put(blobKey(hash), data, IMAGE_TYPE);
  }
  return { imageHash, thumbHash };
}
