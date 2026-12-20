export interface RemotePlace {
  name: string;
  lat: number;
  lng: number;
}

const UA = 'MeridianPartyGame/1.0 (educational party game; place search)';
const cache = new Map<string, { at: number; value: RemotePlace[] | string }>();
const TTL = 10 * 60 * 1000;
let nextSlot = 0;

function remember<T extends RemotePlace[] | string>(key: string, value: T): T {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return value;
}

function cached(key: string): RemotePlace[] | string | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

async function pacedFetch(url: string): Promise<Response | null> {
  const wait = Math.max(0, nextSlot - Date.now());
  if (wait > 2500) return null;
  nextSlot = Math.max(Date.now(), nextSlot) + 1000;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  try {
    return await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    return null;
  }
}

function shorten(value: string): string {
  const parts = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.slice(0, 3).join(', ').slice(0, 80);
}

export async function searchRemote(query: string): Promise<RemotePlace[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 80) return [];
  const key = `s:${q.toLowerCase()}`;
  const hit = cached(key);
  if (Array.isArray(hit)) return hit;

  const nominatim = new URL('https://nominatim.openstreetmap.org/search');
  nominatim.searchParams.set('format', 'jsonv2');
  nominatim.searchParams.set('q', q);
  nominatim.searchParams.set('limit', '5');
  const response = await pacedFetch(nominatim.toString());
  if (response?.ok) {
    const data = (await response.json()) as { display_name?: string; lat?: string; lon?: string }[];
    const places = data
      .map((item) => ({
        name: shorten(item.display_name || ''),
        lat: Number(item.lat),
        lng: Number(item.lon),
      }))
      .filter((item) => item.name && Number.isFinite(item.lat) && Number.isFinite(item.lng));
    if (places.length) return remember(key, places);
  }

  const photon = new URL('https://photon.komoot.io/api/');
  photon.searchParams.set('q', q);
  photon.searchParams.set('limit', '5');
  const fallback = await pacedFetch(photon.toString());
  if (!fallback?.ok) return remember(key, []);
  const data = (await fallback.json()) as {
    features?: { geometry?: { coordinates?: number[] }; properties?: Record<string, string> }[];
  };
  const places = (data.features ?? [])
    .map((feature) => {
      const [lng, lat] = feature.geometry?.coordinates ?? [];
      const props = feature.properties ?? {};
      const name = [props.name, props.city, props.country].filter(Boolean).slice(0, 3).join(', ');
      return { name: name.slice(0, 80), lat: Number(lat), lng: Number(lng) };
    })
    .filter((item) => item.name && Number.isFinite(item.lat) && Number.isFinite(item.lng));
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
  const response = await pacedFetch(nominatim.toString());
  if (response?.ok) {
    const data = (await response.json()) as { display_name?: string };
    const name = shorten(data.display_name || '');
    if (name) return remember(key, name);
  }

  const photon = new URL('https://photon.komoot.io/reverse');
  photon.searchParams.set('lat', String(lat));
  photon.searchParams.set('lon', String(lng));
  const fallback = await pacedFetch(photon.toString());
  if (!fallback?.ok) return remember(key, '');
  const data = (await fallback.json()) as {
    features?: { properties?: Record<string, string> }[];
  };
  const props = data.features?.[0]?.properties ?? {};
  const name = [props.name, props.city, props.country].filter(Boolean).slice(0, 3).join(', ').slice(0, 80);
  return remember(key, name);
}
