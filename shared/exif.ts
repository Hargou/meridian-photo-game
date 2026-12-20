import exifr from 'exifr';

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

/**
 * Read capture time and GPS from the original file.
 * Dates stay as the camera wrote them — no timezone conversion — because EXIF
 * local time is the time the photographer experienced.
 */
export async function readExif(input: unknown): Promise<ExifFound> {
  try {
    const data = (await exifr.parse(input as Parameters<typeof exifr.parse>[0], {
      reviveValues: false,
      gps: true,
      mergeOutput: true,
    })) as Record<string, unknown> | undefined;
    if (!data) return { ...EMPTY };

    const dateRaw = data.DateTimeOriginal ?? data.CreateDate ?? data.ModifyDate;
    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;
    let hour: number | null = null;
    let minute: number | null = null;
    if (typeof dateRaw === 'string') {
      const match = dateRaw.match(DATE_RE);
      if (match) {
        const y = Number(match[1]);
        const mo = Number(match[2]);
        const d = Number(match[3]);
        const h = Number(match[4]);
        const mi = Number(match[5]);
        if (inRange(y, 1850, 2035) && inRange(mo, 1, 12) && inRange(d, 1, 31) && inRange(h, 0, 23) && inRange(mi, 0, 59)) {
          year = y;
          month = mo;
          day = d;
          hour = h;
          minute = mi;
        }
      }
    }

    let lat = typeof data.latitude === 'number' ? data.latitude : null;
    let lng = typeof data.longitude === 'number' ? data.longitude : null;
    if (lat == null || lng == null || !inRange(lat, -90, 90) || !inRange(lng, -180, 180)) {
      lat = null;
      lng = null;
    }
    // A lot of broken exports store 0,0 instead of "no GPS".
    if (lat === 0 && lng === 0) {
      lat = null;
      lng = null;
    }

    return { year, month, day, hour, minute, lat, lng };
  } catch {
    return { ...EMPTY };
  }
}
