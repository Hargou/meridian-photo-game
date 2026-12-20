import assert from 'node:assert/strict';
import { test } from 'node:test';
import { haversineKm } from '../shared/scoring';
import { searchRemote, type RemotePlace } from '../server/geocode';

function expectTown(results: RemotePlace[], name: RegExp, lat: number, lng: number) {
  const hit = results.find((place) => name.test(place.name) && haversineKm(place, { lat, lng }) < 30);
  assert.ok(hit, `missing ${name} in ${results.map((place) => `${place.name} @ ${place.lat.toFixed(2)},${place.lng.toFixed(2)}`).join(' | ')}`);
}

test('live search finds smaller cities and towns, not only major hubs', { timeout: 40_000 }, async () => {
  const naperville = await searchRemote('Naperville');
  expectTown(naperville, /naperville/i, 41.75, -88.15);

  const amherst = await searchRemote('Amherst');
  const amherstCenters = [
    { lat: 42.373, lng: -72.52 },
    { lat: 42.978, lng: -78.8 },
    { lat: 45.816, lng: -64.21 },
  ];
  assert.ok(
    amherst.some((place) => /amherst/i.test(place.name) && amherstCenters.some((center) => haversineKm(place, center) < 40)),
    `missing Amherst in ${amherst.map((place) => place.name).join(' | ')}`,
  );

  const burlington = await searchRemote('Burlington VT');
  expectTown(burlington, /burlington/i, 44.476, -73.212);

  const somerville = await searchRemote('Somerville MA');
  expectTown(somerville, /somerville/i, 42.387, -71.1);
});