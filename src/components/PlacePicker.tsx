import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { haversineKm } from '../../shared/scoring';
import { describePin, searchPlaces } from '../../shared/places';
import { api } from '../lib/api';
import { MapFrame, MapView, type MapMarker } from './MapView';

interface Hit {
  name: string;
  lat: number;
  lng: number;
}

export function PlacePicker({
  lat,
  lng,
  placeName,
  onChange,
  color = '#e23b2f',
  allowDevice = false,
  testId = 'place-map',
  timer,
  action,
}: {
  lat: number | null;
  lng: number | null;
  placeName: string;
  onChange: (lat: number, lng: number, placeName: string) => void;
  color?: string;
  allowDevice?: boolean;
  testId?: string;
  timer?: ReactNode;
  action?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [fly, setFly] = useState<{ lat: number; lng: number; zoom: number; token: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const [searching, setSearching] = useState(false);
  const requestId = useRef(0);
  const token = useRef(1);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const local = searchPlaces(q, 4).map((place) => ({ name: place.name, lat: place.lat, lng: place.lng }));
    setResults(local);
    setSearching(true);
    const id = ++requestId.current;
    const timer = window.setTimeout(() => {
      void api
        .geocode(q)
        .then((data) => {
          if (requestId.current !== id) return;
          setResults(mergePlaces(local, data.results));
          setSearching(false);
        })
        .catch(() => {
          if (requestId.current !== id) return;
          setSearching(false);
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const markers = useMemo<MapMarker[]>(() => {
    if (lat == null || lng == null) return [];
    return [{ id: 'pin', lat, lng, color, kind: 'you', draggable: true, label: 'Your pin' }];
  }, [lat, lng, color]);

  function choose(hit: Hit, zoom = 12) {
    onChange(hit.lat, hit.lng, hit.name);
    token.current += 1;
    setFly({ lat: hit.lat, lng: hit.lng, zoom, token: token.current });
    setQuery(hit.name);
    setOpen(false);
    setLocError('');
  }

  function drop(nextLat: number, nextLng: number) {
    onChange(nextLat, nextLng, describePin(nextLat, nextLng));
    setLocError('');
  }

  function useDevice() {
    if (!navigator.geolocation) {
      setLocError('This browser can’t share a location. Search for a city instead.');
      return;
    }
    setLocating(true);
    setLocError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        choose(
          {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            name: describePin(pos.coords.latitude, pos.coords.longitude) || 'Where I am',
          },
          13,
        );
      },
      () => {
        setLocating(false);
        setLocError('Location permission was blocked. Search for a city instead.');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  }

  return (
    <MapFrame testId={testId} timer={timer} action={action}>
      <MapView
        markers={markers}
        onPick={drop}
        onDrag={(_id, nextLat, nextLng) => drop(nextLat, nextLng)}
        flyTo={fly}
        initial={lat != null && lng != null ? { lat, lng, zoom: 8 } : undefined}
        testId={testId}
      />
      <form
        className="map-search"
        onSubmit={(event) => {
          event.preventDefault();
          if (results[0]) choose(results[0]);
        }}
      >
        <input
          data-testid="place-search"
          value={query}
          placeholder="Search a city or place"
          aria-label="Search a city or place"
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
        />
        {open && (searching || results.length > 0) && (
          <div className="map-results">
            {searching && <p className="map-status">Searching places…</p>}
            {results.length > 0 && (
              <ul>
                {results.map((hit) => (
                  <li key={`${hit.name}-${hit.lat}`}>
                    <button type="button" onClick={() => choose(hit)}>
                      {hit.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
      {lat == null && <p className="map-hint">Tap the map to drop a pin</p>}
      {lat != null && <p className="pin-chip">{placeName || 'Pin dropped'}</p>}
      {allowDevice && (
        <button type="button" className="locate" onClick={useDevice} disabled={locating}>
          {locating ? 'Finding you…' : 'Use where I am'}
        </button>
      )}
      {locError && <p className="map-error">{locError}</p>}
    </MapFrame>
  );
}

function lead(name: string): string {
  return name.split(',')[0]?.trim().toLowerCase() ?? '';
}

function mergePlaces(local: Hit[], remote: Hit[]): Hit[] {
  const merged: Hit[] = [];
  for (const hit of remote) {
    if (!Number.isFinite(hit.lat) || !Number.isFinite(hit.lng) || !hit.name) continue;
    const duplicate = merged.some((place) => haversineKm(place, hit) < 12 && (lead(place.name) === lead(hit.name) || haversineKm(place, hit) < 1.5));
    if (!duplicate) merged.push(hit);
  }
  for (const hit of local) {
    const duplicate = merged.some((place) => haversineKm(place, hit) < 25);
    if (!duplicate) merged.push(hit);
  }
  return merged.slice(0, 8);
}
