import { haversineKm } from '../shared/scoring';

export interface RemotePlace {
  name: string;
  lat: number;
  lng: number;
}

const UA = 'MeridianPartyGame/1.0 (educational party game; place search)';
const cache = new Map<string, { at: number; value: RemotePlace[] | string }>();
const HIT_TTL = 10 * 60 * 1000;
const MISS_TTL = 20 * 1000;
let nominatimChain: Promise<void> = Promise.resolve();
let nominatimAt = 0;

function remember<T extends RemotePlace[] | string>(key: string, value: T): T {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 400) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return value;
}

function isMiss(value: RemotePlace[] | string): boolean {
  return value === '' || (Array.isArray(value) && value.length === 0);
}

function cached(key: string): RemotePlace[] | string | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  const ttl = isMiss(hit.value) ? MISS_TTL : HIT_TTL;
  if (Date.now() - hit.at > ttl) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function uniqueParts(parts: (string | undefined)[]): string {
  const out: string[] = [];
  for (const part of parts) {
    const text = (part || '').trim();
    if (!text) continue;
    if (out.some((existing) => existing.toLowerCase() === text.toLowerCase())) continue;
    out.push(text);
  }
  return out.slice(0, 3).join(', ').slice(0, 96);
}

function shorten(value: string): string {
  const parts = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, 3).join(', ').slice(0, 96);
}

async function paceNominatim(): Promise<void> {
  const run = nominatimChain.then(async () => {
    const wait = Math.max(0, nominatimAt - Date.now());
    nominatimAt = Math.max(Date.now(), nominatimAt) + 1100;
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  });
  nominatimChain = run.catch(() => undefined);
  return run;
}

async function fetchJson(url: string, pace: boolean): Promise<unknown | null> {
  try {
    if (pace) await paceNominatim();
    const response = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

interface NominatimHit {
  display_name?: string;
  lat?: string;
  lon?: string;
  name?: string;
  address?: Record<string, string | undefined>;
}

function nominatimName(item: NominatimHit): string {
  const address = item.address ?? {};
  const locality =
    address.city ||
    address.town ||
    address.village ||
    address.hamlet ||
    address.municipality ||
    address.suburb ||
    address.neighbourhood ||
    address.city_district;
  const feature = item.name || address.amenity || address.tourism || address.historic || address.university || address.college || address.building;
  const region = address.state || address.region;
  const country = address.country;
  if (feature && locality && feature.toLowerCase() !== locality.toLowerCase()) {
    return uniqueParts([feature, locality, region || country]);
  }
  const named = uniqueParts([feature || locality, region, country]);
  return named || shorten(item.display_name || '');
}

async function fetchNominatim(query: string): Promise<RemotePlace[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '8');
  const data = (await fetchJson(url.toString(), true)) as NominatimHit[] | null;
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => ({
      name: nominatimName(item),
      lat: Number(item.lat),
      lng: Number(item.lon),
    }))
    .filter((item) => item.name && Number.isFinite(item.lat) && Number.isFinite(item.lng));
}

async function fetchPhoton(query: string): Promise<RemotePlace[]> {
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '8');
  url.searchParams.set('lang', 'en');
  const data = (await fetchJson(url.toString(), false)) as {
    features?: { geometry?: { coordinates?: number[] }; properties?: Record<string, string | undefined> }[];
  } | null;
  return (data?.features ?? [])
    .map((feature) => {
      const [lng, lat] = feature.geometry?.coordinates ?? [];
      const props = feature.properties ?? {};
      const area = props.state || props.county || (props.city && props.city !== props.name ? props.city : '');
      const name = uniqueParts([props.name || props.street || props.city, area, props.country]);
      return { name, lat: Number(lat), lng: Number(lng) };
    })
    .filter((item) => item.name && Number.isFinite(item.lat) && Number.isFinite(item.lng));
}

function dedupe(places: RemotePlace[]): RemotePlace[] {
  const out: RemotePlace[] = [];
  for (const place of places) {
    const lead = place.name.split(',')[0]?.trim().toLowerCase() ?? '';
    const duplicate = out.some((existing) => {
      const near = haversineKm(existing, place) < 12;
      const same = (existing.name.split(',')[0]?.trim().toLowerCase() ?? '') === lead;
      return near && (same || haversineKm(existing, place) < 1.5);
    });
    if (!duplicate) out.push(place);
  }
  return out;
}

export async function searchRemote(query: string): Promise<RemotePlace[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 80) return [];
  const key = `s:${q.toLowerCase()}`;
  const hit = cached(key);
  if (Array.isArray(hit)) return hit;

  const [photon, nominatim] = await Promise.all([fetchPhoton(q), fetchNominatim(q)]);
  const places = dedupe([...photon, ...nominatim]).slice(0, 8);
  return remember(key, places);
}

export async function reverseRemote(lat: number, lng: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  const key = `r:${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cached(key);
  if (typeof hit === 'string') return hit;

  const nominatim = new URL('https://nominatim.openstreetmap.org/reverse');
  nominatim.searchParams.set('format', 'jsonv2');
  nominatim.searchParams.set('lat', String(lat));
  nominatim.searchParams.set('lon', String(lng));
  nominatim.searchParams.set('zoom', '12');
  const named = (await fetchJson(nominatim.toString(), true)) as { display_name?: string; address?: Record<string, string | undefined>; name?: string } | null;
  const fromNominatim = named ? nominatimName(named) : '';
  if (fromNominatim) return remember(key, fromNominatim);

  const photon = new URL('https://photon.komoot.io/reverse');
  photon.searchParams.set('lat', String(lat));
  photon.searchParams.set('lon', String(lng));
  const data = (await fetchJson(photon.toString(), false)) as {
    features?: { properties?: Record<string, string | undefined> }[];
  } | null;
  const props = data?.features?.[0]?.properties ?? {};
  const name = uniqueParts([props.name || props.city, props.state || props.county, props.country]);
  return remember(key, name);
}
