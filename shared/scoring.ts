/** TimeGuessr-style scores. Place and time each top out at 5,000. */

export interface When {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface Where {
  lat: number;
  lng: number;
}

export interface ScoreParts {
  distanceKm: number;
  locationPoints: number;
  yearDiff: number;
  dayDiff: number;
  minuteDiff: number;
  timePoints: number;
  ownerPoints: number;
  total: number;
}

const EARTH_KM = 6371;
const PLACE_DECAY_KM = 2000;
const YEAR_WEIGHT = 2500;
const DATE_WEIGHT = 1500;
const CLOCK_WEIGHT = 1000;
const YEAR_DECAY = 12;
const DAY_DECAY = 50;
const HOUR_DECAY = 3.5;

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function haversineKm(a: Where, b: Where): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 5,000 on the pin, then a smooth exponential falloff. ~2,000 km still scores a region. */
export function locationPoints(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return 0;
  if (distanceKm <= 0.025) return 5000;
  return clamp(Math.round(5000 * Math.exp(-distanceKm / PLACE_DECAY_KM)), 0, 5000);
}

export function dayOfYear(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.round((current - start) / 86_400_000) + 1;
}

/** Calendar distance ignoring year, so 31 Dec and 1 Jan are one day apart. */
export function circularDayDiff(a: When, b: When): number {
  const norm = (year: number, doy: number) => {
    if (!isLeap(year)) return doy;
    if (doy === 60) return 59.5;
    if (doy > 60) return doy - 1;
    return doy;
  };
  const na = norm(a.year, dayOfYear(a.year, a.month, a.day));
  const nb = norm(b.year, dayOfYear(b.year, b.month, b.day));
  const diff = Math.abs(na - nb);
  return Math.min(diff, 365 - diff);
}

export function circularMinuteDiff(a: When, b: When): number {
  const ma = a.hour * 60 + a.minute;
  const mb = b.hour * 60 + b.minute;
  const diff = Math.abs(ma - mb);
  return Math.min(diff, 1440 - diff);
}

export function timePoints(truth: When, guess: When): Pick<ScoreParts, 'timePoints' | 'yearDiff' | 'dayDiff' | 'minuteDiff'> {
  const yearDiff = Math.abs(truth.year - guess.year);
  const dayDiff = circularDayDiff(truth, guess);
  const minuteDiff = circularMinuteDiff(truth, guess);
  const yearPart = YEAR_WEIGHT * Math.exp(-yearDiff / YEAR_DECAY);
  const datePart = DATE_WEIGHT * Math.exp(-dayDiff / DAY_DECAY);
  const clockPart = CLOCK_WEIGHT * Math.exp(-(minuteDiff / 60) / HOUR_DECAY);
  return {
    yearDiff,
    dayDiff,
    minuteDiff,
    timePoints: clamp(Math.round(yearPart + datePart + clockPart), 0, 5000),
  };
}

export function scoreGuess(
  truth: When & Where,
  guess: When & Where & { ownerId?: string | null },
  options: { guessOwner: boolean; ownerId: string },
): ScoreParts {
  const distanceKm = haversineKm(truth, guess);
  const place = locationPoints(distanceKm);
  const time = timePoints(truth, guess);
  const ownerPoints =
    options.guessOwner && guess.ownerId && guess.ownerId === options.ownerId ? 1000 : 0;
  return {
    distanceKm,
    locationPoints: place,
    ...time,
    ownerPoints,
    total: place + time.timePoints + ownerPoints,
  };
}

export interface PartialScore {
  distanceKm: number | null;
  locationPoints: number;
  yearDiff: number | null;
  dayDiff: number | null;
  minuteDiff: number | null;
  timePoints: number;
  ownerPoints: number;
  total: number;
}

/** Score only the parts the player actually set. An untouched clock or an empty map is zero, not a default. */
export function scorePartial(
  truth: When & Where,
  guess: { where: Where | null; when: When | null; ownerId?: string | null },
  options: { guessOwner: boolean; ownerId: string },
): PartialScore {
  const distanceKm = guess.where ? haversineKm(truth, guess.where) : null;
  const place = distanceKm == null ? 0 : locationPoints(distanceKm);
  const time = guess.when ? timePoints(truth, guess.when) : null;
  const ownerPoints = options.guessOwner && guess.ownerId && guess.ownerId === options.ownerId ? 1000 : 0;
  const timePointsValue = time?.timePoints ?? 0;
  return {
    distanceKm,
    locationPoints: place,
    yearDiff: time?.yearDiff ?? null,
    dayDiff: time?.dayDiff ?? null,
    minuteDiff: time?.minuteDiff ?? null,
    timePoints: timePointsValue,
    ownerPoints,
    total: place + timePointsValue + ownerPoints,
  };
}
