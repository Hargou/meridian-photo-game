import { describePin } from '../../shared/places';
import { readExif } from '../../shared/exif';

export interface WhenValue {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface DraftPhoto {
  localId: string;
  name: string;
  previewUrl: string;
  blob: Blob;
  when: WhenValue;
  lat: number | null;
  lng: number | null;
  placeName: string;
  dateFromExif: boolean;
  gpsFromExif: boolean;
  dateTouched: boolean;
}

export const NEUTRAL_WHEN: WhenValue = { year: 2000, month: 6, day: 15, hour: 14, minute: 0 };

function isHeic(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith('.heic') || name.endsWith('.heif') || file.type === 'image/heic' || file.type === 'image/heif';
}

async function convertHeic(file: File): Promise<Blob> {
  const mod = (await import('heic2any')) as { default?: (options: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]> };
  const heic2any = mod.default ?? (mod as unknown as (options: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>);
  const converted = await new Promise<Blob | Blob[]>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), 8000);
    heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 }).then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
  const blob = Array.isArray(converted) ? converted[0] : converted;
  if (!blob) throw new Error('empty');
  return blob;
}

export async function compressImage(input: Blob, maxEdge = 1920, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('encode'))), 'image/jpeg', quality);
    });
    return blob;
  } finally {
    bitmap.close();
  }
}

export async function preparePhoto(file: File): Promise<DraftPhoto> {
  const found = await readExif(file);
  let working: Blob = file;
  if (isHeic(file)) {
    try {
      working = await convertHeic(file);
    } catch {
      throw new Error(`${file.name} is a HEIC photo this browser couldn’t convert. Export it as a JPEG and try again.`);
    }
  }
  let blob: Blob;
  try {
    blob = await compressImage(working);
  } catch {
    if (working.type === 'image/jpeg' || file.type === 'image/jpeg') blob = working;
    else throw new Error(`Couldn’t read ${file.name}. Try a JPEG, PNG, or WebP.`);
  }
  const dateFromExif = found.year != null && found.month != null && found.day != null && found.hour != null && found.minute != null;
  const gpsFromExif = found.lat != null && found.lng != null;
  return {
    localId: crypto.randomUUID(),
    name: file.name,
    previewUrl: URL.createObjectURL(blob),
    blob,
    when: dateFromExif
      ? { year: found.year!, month: found.month!, day: found.day!, hour: found.hour!, minute: found.minute! }
      : { ...NEUTRAL_WHEN },
    lat: gpsFromExif ? found.lat : null,
    lng: gpsFromExif ? found.lng : null,
    placeName: gpsFromExif && found.lat != null && found.lng != null ? describePin(found.lat, found.lng) : '',
    dateFromExif,
    gpsFromExif,
    dateTouched: dateFromExif,
  };
}

export function sample<T>(items: T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

export function releaseDrafts(drafts: DraftPhoto[]) {
  for (const draft of drafts) URL.revokeObjectURL(draft.previewUrl);
}
