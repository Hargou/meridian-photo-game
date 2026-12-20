import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { cx } from '../lib/cx';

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
  const propsRef = useRef({ onPick, onDrag, initial });
  propsRef.current = { onPick, onDrag, initial };

  useEffect(() => {
    const el = elRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, {
      worldCopyJump: true,
      zoomControl: false,
      minZoom: 2,
      maxZoom: 18,
      attributionControl: true,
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
      propsRef.current.onPick?.(event.latlng.lat, event.latlng.lng);
    });
    mapRef.current = map;
    groupRef.current = group;
    const keepGesture = (event: Event) => event.stopPropagation();
    el.addEventListener('touchstart', keepGesture, { passive: true });
    el.addEventListener('touchmove', keepGesture, { passive: true });
    const refresh = () => map.invalidateSize();
    const a = window.setTimeout(refresh, 60);
    const b = window.setTimeout(refresh, 320);
    window.addEventListener('resize', refresh);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
      window.removeEventListener('resize', refresh);
      el.removeEventListener('touchstart', keepGesture);
      el.removeEventListener('touchmove', keepGesture);
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    if (!map || !group) return;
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
    if (fit && markers.length) {
      const bounds = L.latLngBounds(markers.map((marker) => [marker.lat, marker.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.35), { animate: false, maxZoom: 14, padding: [28, 28] });
    }
  }, [markers, lines, fit]);

  useEffect(() => {
    if (!flyTo || !mapRef.current) return;
    mapRef.current.flyTo([flyTo.lat, flyTo.lng], flyTo.zoom ?? 12, { duration: 0.5 });
  }, [flyTo?.token]);

  return <div ref={elRef} className={cx('map-canvas', className)} data-testid={testId} />;
}
