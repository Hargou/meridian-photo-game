import sharp from 'sharp';
import { GameError } from './errors';

export function decodeImage(input: string): Buffer {
  const match = input.match(/^data:[^;]+;base64,([\s\S]+)$/);
  const b64 = (match ? match[1] : input).replace(/\s/g, '');
  if (!b64) throw new GameError(400, 'That photo was empty.');
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length < 32) throw new GameError(400, 'That photo was empty.');
  if (buffer.length > 12_000_000) throw new GameError(400, 'That photo is too large.');
  return buffer;
}

/** Re-encode so orientation is applied and EXIF, GPS, and camera data are gone. */
export async function toCleanJpeg(input: Buffer): Promise<Buffer> {
  try {
    return await sharp(input, { failOn: 'none', limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new GameError(400, 'That file could not be read as a photo.');
  }
}
