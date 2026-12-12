import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { DashError, type HostServices } from '@dash/contract';

const MAX_BYTES = 8_000_000;
const WIDTH = 1600;

/** Raster formats by magic bytes (never by Content-Type or extension); SVG and everything else is refused. */
function isRaster(b: Uint8Array): boolean {
  const at = (i: number, ...v: number[]): boolean => v.every((x, k) => b[i + k] === x);
  return (
    at(0, 0xff, 0xd8, 0xff) ||
    at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ||
    (at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) ||
    (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50))
  );
}

/**
 * Fetches a recipe image through `host.http`, verifies and re-encodes it to WebP (metadata dropped) and stores it as a blob.
 * Returns the blob key. Throws `DashError('upstream')` for anything that is not a usable image.
 */
export async function storeRecipeImage(host: HostServices, url: string): Promise<string> {
  const res = await host.http.fetch<Uint8Array>(url, { as: 'buffer', maxBytes: MAX_BYTES, rule: 'publicUrl', timeoutMs: 15_000 });
  if (res.status !== 200) throw new DashError('upstream', `image answered ${res.status}`);
  const bytes = res.data;
  if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_BYTES || !isRaster(bytes)) {
    throw new DashError('upstream', 'not a supported image');
  }
  let webp: Buffer;
  try {
    webp = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' })
      .rotate()
      .resize({ width: WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    throw new DashError('upstream', 'image could not be decoded');
  }
  const key = `imp:${createHash('sha256').update(webp).digest('hex').slice(0, 32)}`;
  await host.store.blob.put(key, webp, 'image/webp');
  return key;
}
