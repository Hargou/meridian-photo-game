import exifr from 'exifr';
import ExifReader from 'exifreader';

export interface ExifFound {
  year: number | null;
  month: number | null;
  day: number | null;
  hour: number | null;
  minute: number | null;
  lat: number | null;
  lng: number | null;
}

const EMPTY: ExifFound = {
  year: null,
  month: null,
  day: null,
  hour: null,
  minute: null,
  lat: null,
  lng: null,
};

const DATE_RE = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})/;

function inRange(n: number, min: number, max: number): boolean {
  return Number.isFinite(n) && n >= min && n <= max;
}

function empty(): ExifFound {
  return { ...EMPTY };
}

export function hasExifDate(found: ExifFound): boolean {
  return found.year != null && found.month != null && found.day != null && found.hour != null && found.minute != null;
}

export function hasExifGps(found: ExifFound): boolean {
  return found.lat != null && found.lng != null;
}

/** Keep a date or a GPS pair from whichever parser actually found it. Never mix halves of a pair. */
export function combineExif(primary: ExifFound, extra: ExifFound): ExifFound {
  const date = hasExifDate(primary) ? primary : extra;
  const gps = hasExifGps(primary) ? primary : extra;
  return {
    year: date.year,
    month: date.month,
    day: date.day,
    hour: date.hour,
    minute: date.minute,
    lat: gps.lat,
    lng: gps.lng,
  };
}

function collectText(raw: unknown): string {
  if (raw == null) return '';
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
  if (Array.isArray(raw)) return raw.map((item) => collectText(item)).filter(Boolean).join(' ');
  if (typeof raw === 'object') {
    const obj = raw as { value?: unknown; description?: unknown };
    if (Array.isArray(obj.value) && obj.value.every((item) => typeof item === 'string' || typeof item === 'number')) {
      return obj.value.map((item) => String(item)).join(' ');
    }
    if (typeof obj.description === 'string' || typeof obj.description === 'number') return String(obj.description);
    if (typeof obj.value === 'string' || typeof obj.value === 'number') return String(obj.value);
  }
  return '';
}

function refLetter(raw: unknown): string {
  const text = collectText(raw).toUpperCase();
  if (!text) return '';
  if (text === 'S' || text.startsWith('S ') || text.includes('SOUTH')) return 'S';
  if (text === 'W' || text.startsWith('W ') || text.includes('WEST')) return 'W';
  if (text === 'N' || text.startsWith('N ') || text.includes('NORTH')) return 'N';
  if (text === 'E' || text.startsWith('E ') || text.includes('EAST')) return 'E';
  return '';
}

function applyRef(value: number, ref: string): number | null {
  if (!Number.isFinite(value)) return null;
  if ((ref === 'S' || ref === 'W') && value > 0) return -value;
  if (ref === 'N' || ref === 'E') return Math.abs(value);
  return value;
}

function component(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (Array.isArray(value) && value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number' && value[1] !== 0) {
    return value[0] / value[1];
  }
  return null;
}

function dmsToDecimal(parts: unknown[]): number | null {
  const deg = component(parts[0]);
  if (deg == null) return null;
  const min = parts.length > 1 ? (component(parts[1]) ?? 0) : 0;
  const sec = parts.length > 2 ? (component(parts[2]) ?? 0) : 0;
  return deg + min / 60 + sec / 3600;
}

/**
 * Decimal degrees from a GPS tag.
 * Accepts a signed number, a DMS array (numbers or EXIF rationals), an "41,45.32N" string,
 * or an ExifReader tag whose description is already decimal.
 */
export function decimalFromGps(raw: unknown, ref?: unknown): number | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') return applyRef(raw, refLetter(ref));
  if (typeof raw === 'string') return parseGpsString(raw, ref);
  if (Array.isArray(raw)) {
    const dec = dmsToDecimal(raw);
    return dec == null ? null : applyRef(dec, refLetter(ref));
  }
  if (typeof raw === 'object') {
    const obj = raw as { description?: unknown; value?: unknown };
    if (typeof obj.description === 'number') return applyRef(obj.description, refLetter(ref));
    if (typeof obj.description === 'string') {
      const parsed = parseGpsString(obj.description, ref);
      if (parsed != null) return parsed;
    }
    if (obj.value != null) return decimalFromGps(obj.value, ref);
  }
  return null;
}

function parseGpsString(text: string, ref: unknown): number | null {
  const trimmed = text.trim();
  if (!trimmed || !/\d/.test(trimmed)) return null;
  let body = trimmed;
  let direction = refLetter(ref);
  const trailing = trimmed.match(/^(.*?)([NSEW])$/i);
  if (trailing && /\d/.test(trailing[1])) {
    body = trailing[1].trim();
    direction = trailing[2].toUpperCase();
  }
  const comma = body.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(-?\d+(?:\.\d+)?))?$/);
  if (comma) {
    const deg = Number(comma[1]);
    const min = Number(comma[2]);
    const sec = comma[3] != null ? Number(comma[3]) : 0;
    return applyRef(deg + min / 60 + sec / 3600, direction);
  }
  const dms = body.match(
    /^(-?\d+(?:\.\d+)?)\s*(?:°|deg)?\s*(?:(-?\d+(?:\.\d+)?)\s*(?:'|′|min)?)?\s*(?:(-?\d+(?:\.\d+)?)\s*(?:"|″|sec)?)?$/i,
  );
  if (dms && (dms[2] != null || /[°'″"]/.test(body))) {
    const deg = Number(dms[1]);
    const min = dms[2] != null ? Number(dms[2]) : 0;
    const sec = dms[3] != null ? Number(dms[3]) : 0;
    return applyRef(deg + min / 60 + sec / 3600, direction);
  }
  if (/^-?\d+(?:\.\d+)?$/.test(body)) return applyRef(Number(body), direction);
  return null;
}

function parseDate(raw: unknown): Pick<ExifFound, 'year' | 'month' | 'day' | 'hour' | 'minute'> {
  const text = dateText(raw);
  if (!text) return { year: null, month: null, day: null, hour: null, minute: null };
  const match = text.match(DATE_RE);
  if (!match) return { year: null, month: null, day: null, hour: null, minute: null };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!inRange(year, 1850, 2035) || !inRange(month, 1, 12) || !inRange(day, 1, 31) || !inRange(hour, 0, 23) || !inRange(minute, 0, 59)) {
    return { year: null, month: null, day: null, hour: null, minute: null };
  }
  return { year, month, day, hour, minute };
}

function dateText(raw: unknown): string | null {
  if (typeof raw === 'string') return raw;
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { description?: unknown; value?: unknown };
  if (typeof obj.description === 'string' && DATE_RE.test(obj.description)) return obj.description;
  if (typeof obj.value === 'string' && DATE_RE.test(obj.value)) return obj.value;
  if (Array.isArray(obj.value) && typeof obj.value[0] === 'string' && DATE_RE.test(obj.value[0])) return obj.value[0];
  return null;
}

function pair(latRaw: unknown, lngRaw: unknown, latRef?: unknown, lngRef?: unknown): { lat: number; lng: number } | null {
  const lat = decimalFromGps(latRaw, latRef);
  const lng = decimalFromGps(lngRaw, lngRef);
  if (lat == null || lng == null) return null;
  if (!inRange(lat, -90, 90) || !inRange(lng, -180, 180)) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function foundFromExifrData(data: Record<string, unknown> | undefined): ExifFound {
  if (!data) return empty();
  const date = parseDate(data.DateTimeOriginal ?? data.CreateDate ?? data.DateTimeDigitized ?? data.ModifyDate);
  const nested = data.gps && typeof data.gps === 'object' ? (data.gps as Record<string, unknown>) : null;
  const gps =
    pair(data.latitude, data.longitude) ??
    pair(data.GPSLatitude, data.GPSLongitude, data.GPSLatitudeRef, data.GPSLongitudeRef) ??
    (nested ? pair(nested.Latitude ?? nested.latitude, nested.Longitude ?? nested.longitude) : null);
  return { ...date, lat: gps?.lat ?? null, lng: gps?.lng ?? null };
}

export function foundFromExifReaderTags(tags: unknown): ExifFound {
  const root = (tags ?? {}) as {
    exif?: Record<string, unknown>;
    xmp?: Record<string, unknown>;
    gps?: { Latitude?: unknown; Longitude?: unknown };
    GPSLatitude?: unknown;
    GPSLongitude?: unknown;
    GPSLatitudeRef?: unknown;
    GPSLongitudeRef?: unknown;
    DateTimeOriginal?: unknown;
  };
  const exif = root.exif ?? {};
  const xmp = root.xmp ?? {};
  const date = [exif.DateTimeOriginal, exif.CreateDate, exif.DateTimeDigitized, exif.ModifyDate, xmp.DateTimeOriginal, xmp.CreateDate, xmp.DateCreated, root.DateTimeOriginal]
    .map((value) => parseDate(value))
    .find((value) => value.year != null) ?? { year: null, month: null, day: null, hour: null, minute: null };
  const gps =
    pair(root.gps?.Latitude, root.gps?.Longitude) ??
    pair(exif.GPSLatitude, exif.GPSLongitude, exif.GPSLatitudeRef, exif.GPSLongitudeRef) ??
    pair(xmp.GPSLatitude, xmp.GPSLongitude, xmp.GPSLatitudeRef, xmp.GPSLongitudeRef) ??
    pair(root.GPSLatitude, root.GPSLongitude, root.GPSLatitudeRef, root.GPSLongitudeRef);
  return { ...date, lat: gps?.lat ?? null, lng: gps?.lng ?? null };
}

async function toBytes(input: unknown): Promise<Uint8Array | null> {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (typeof Blob !== 'undefined' && input instanceof Blob) return new Uint8Array(await input.arrayBuffer());
  return null;
}

async function readExifrSafe(input: unknown): Promise<ExifFound> {
  try {
    const data = (await exifr.parse(input as Parameters<typeof exifr.parse>[0], {
      reviveValues: false,
      gps: true,
      mergeOutput: true,
    })) as Record<string, unknown> | undefined;
    return foundFromExifrData(data);
  } catch {
    return empty();
  }
}

async function readExifReaderSafe(input: unknown): Promise<ExifFound> {
  try {
    const bytes = await toBytes(input);
    if (!bytes) return empty();
    const loaded = ExifReader.load(bytes, { expanded: true });
    const tags = loaded instanceof Promise ? await loaded : loaded;
    return foundFromExifReaderTags(tags);
  } catch {
    return empty();
  }
}

/**
 * Read capture time and GPS from the original file, before any HEIC conversion or canvas re-encode.
 * Dates stay as the camera wrote them — no timezone conversion.
 * exifr runs first. If it misses the date or the GPS pair (including newer iPhone HEIC files whose
 * ftyp box is longer than exifr accepts), ExifReader fills whatever is still missing.
 */
export async function readExif(input: unknown): Promise<ExifFound> {
  const primary = await readExifrSafe(input);
  if (hasExifDate(primary) && hasExifGps(primary)) return primary;
  const extra = await readExifReaderSafe(input);
  return combineExif(primary, extra);
}
