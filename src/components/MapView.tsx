import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import { cx } from '../lib/cx';

interface MapFullApi {
  expanded: boolean;
  toggle: () => void;
  close: () => void;
  testId?: string;
}

const MapFullContext = createContext<MapFullApi>({
  expanded: false,
  toggle: () => {},
  close: () => {},
});

export function MapFrame({
  children,
  className,
  testId,
  timer,
  action,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
  timer?: ReactNode;
  action?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const close = () => setExpanded(false);
  const toggle = () => setExpanded((open) => !open);

  useEffect(() => {
    if (!expanded) return;
    const locked = document.body;
    const scrollY = window.scrollY;
    locked.classList.add('map-lock');
    document.documentElement.classList.add('map-lock');
    locked.style.top = `-${scrollY}px`;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      locked.classList.remove('map-lock');
      document.documentElement.classList.remove('map-lock');
      locked.style.top = '';
      window.removeEventListener('keydown', onKey);
      window.scrollTo(0, scrollY);
    };
  }, [expanded]);

  const node = (
    <MapFullContext.Provider value={{ expanded, toggle, close, testId }}>
      <div className={cx('map-frame', className, expanded && 'map-full', expanded && action != null && 'map-full-actions')} data-testid={testId ? `${testId}-frame` : undefined}>
        {children}
        {expanded && (
          <div className="map-full-top">
            <button type="button" className="map-done" data-testid={testId ? `${testId}-done` : undefined} onClick={close}>
              Done
            </button>
            {timer && (
              <div className="map-timer-pill" data-testid="fullscreen-timer">
                {timer}
              </div>
            )}
          </div>
        )}
        {expanded && action && <div className="map-full-action">{action}</div>}
      </div>
    </MapFullContext.Provider>
  );

  if (expanded && typeof document !== 'undefined') return createPortal(node, document.body);
  return node;
}

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label?: string;
  letter?: string;
  kind: 'guess' | 'truth' | 'you';
  draggable?: boolean;
}

export interface MapLine {
  id: string;
  a: [number, number];
  b: [number, number];
  color: string;
}

interface FlyTo {
  lat: number;
  lng: number;
  zoom?: number;
  token: number;
}

function shortLine(a: [number, number], b: [number, number]): [number, number][] {
  let lng = b[1];
  const diff = lng - a[1];
  if (diff > 180) lng -= 360;
  if (diff < -180) lng += 360;
  return [a, [b[0], lng]];
}

export function MapView({
  markers,
  lines = [],
  onPick,
  onDrag,
  flyTo,
  fit = false,
  initial,
  testId,
  className,
}: {
  markers: MapMarker[];
  lines?: MapLine[];
  onPick?: (lat: number, lng: number) => void;
  onDrag?: (id: string, lat: number, lng: number) => void;
  flyTo?: FlyTo | null;
  fit?: boolean;
  initial?: { lat: number; lng: number; zoom: number };
  testId?: string;
  className?: string;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef('');
  const propsRef = useRef({ onPick, onDrag, initial });
  propsRef.current = { onPick, onDrag, initial };
  const full = useContext(MapFullContext);

  useEffect(() => {
    const el = elRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, {
      worldCopyJump: true,
      zoomControl: false,
      minZoom: 2,
      maxZoom: 18,
      attributionControl: true,
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    const start = propsRef.current.initial;
    map.setView(start ? [start.lat, start.lng] : [20, 0], start?.zoom ?? 2);
    const group = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      const drag = map.dragging as L.Handler & { moved?: () => boolean };
      if (drag.moved?.()) return;
      propsRef.current.onPick?.(event.latlng.lat, event.latlng.lng);
    });
    const publish = () => {
      const center = map.getCenter();
      el.dataset.lat = center.lat.toFixed(5);
      el.dataset.lng = center.lng.toFixed(5);
    };
    map.on('move', publish);
    publish();
    mapRef.current = map;
    groupRef.current = group;
    const refresh = () => map.invalidateSize();
    const a = window.setTimeout(refresh, 60);
    const b = window.setTimeout(refresh, 320);
    window.addEventListener('resize', refresh);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
      window.removeEventListener('resize', refresh);
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    const el = elRef.current;
    if (!map || !group || !el) return;
    group.clearLayers();
    for (const line of lines) {
      L.polyline(shortLine(line.a, line.b), {
        color: line.color,
        weight: 2,
        opacity: 0.8,
        dashArray: '5 7',
      }).addTo(group);
    }
    for (const marker of markers) {
      const truth = marker.kind === 'truth';
      const icon = L.divIcon({
        className: 'pin-icon',
        html: `<span class="pin ${truth ? 'pin-truth' : ''}" style="--pin:${marker.color}">${truth ? '' : marker.letter ?? ''}</span>`,
        iconSize: truth ? [18, 18] : [26, 26],
        iconAnchor: truth ? [9, 9] : [13, 13],
      });
      const point = L.marker([marker.lat, marker.lng], {
        icon,
        draggable: Boolean(marker.draggable),
        autoPan: false,
        keyboard: false,
        zIndexOffset: truth ? 800 : 400,
      });
      if (marker.label) {
        point.bindTooltip(marker.label, {
          permanent: truth,
          direction: 'top',
          offset: [0, truth ? -12 : -14],
        });
      }
      if (marker.draggable) {
        point.on('dragend', () => {
          const ll = point.getLatLng();
          propsRef.current.onDrag?.(marker.id, ll.lat, ll.lng);
        });
      }
      point.addTo(group);
    }
    const pin = markers.find((marker) => marker.draggable);
    if (pin) {
      el.dataset.pinLat = pin.lat.toFixed(5);
      el.dataset.pinLng = pin.lng.toFixed(5);
    } else {
      delete el.dataset.pinLat;
      delete el.dataset.pinLng;
    }
    const fitKey = markers.map((marker) => `${marker.lat.toFixed(5)},${marker.lng.toFixed(5)}`).join('|');
    if (fit && markers.length && fitKey !== fittedRef.current) {
      fittedRef.current = fitKey;
      const bounds = L.latLngBounds(markers.map((marker) => [marker.lat, marker.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.35), { animate: false, maxZoom: 14, padding: [28, 28] });
    }
  }, [markers, lines, fit]);

  useEffect(() => {
    if (!flyTo || !mapRef.current) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    mapRef.current.flyTo([flyTo.lat, flyTo.lng], flyTo.zoom ?? 12, { duration: reduce ? 0 : 0.5, animate: !reduce });
  }, [flyTo?.token]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancel = false;
    const refresh = () => {
      if (!cancel) map.invalidateSize({ animate: false });
    };
    refresh();
    const frame = requestAnimationFrame(() => {
      refresh();
      requestAnimationFrame(refresh);
    });
    const soon = window.setTimeout(refresh, 60);
    const later = window.setTimeout(refresh, 320);
    return () => {
      cancel = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(soon);
      window.clearTimeout(later);
    };
  }, [full.expanded]);

  return (
    <>
      <div ref={elRef} className={cx('map-canvas', className)} data-testid={testId} />
      <button
        type="button"
        className="map-expand"
        data-testid={full.testId ? `${full.testId}-expand` : undefined}
        aria-pressed={full.expanded}
        aria-label={full.expanded ? 'Close fullscreen map' : 'Expand map'}
        onClick={(event) => {
          event.stopPropagation();
          full.toggle();
        }}
      >
        Expand
      </button>
    </>
  );
}
