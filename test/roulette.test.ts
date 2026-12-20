import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawSmart, slotCount, type ScanRecord } from '../shared/roulette';

test('the draw size follows the round setting and the photos already on the roll', () => {
  assert.equal(slotCount(5, 0), 5);
  assert.equal(slotCount(10, 7), 8);
  assert.equal(slotCount(5, 12), 3);
  assert.equal(slotCount(5, 15), 0);
  assert.equal(slotCount('all', 0), 8);
  assert.equal(slotCount('all', 14), 1);
});

test('smart draw keeps dated, located photos ahead of the rest', () => {
  const items: ScanRecord[] = [
    { id: 'plain-a', hasDate: false, hasGps: false },
    { id: 'good-a', hasDate: true, hasGps: true },
    { id: 'date-only', hasDate: true, hasGps: false },
    { id: 'good-b', hasDate: true, hasGps: true },
    { id: 'gps-only', hasDate: false, hasGps: true },
    { id: 'plain-b', hasDate: false, hasGps: false },
  ];
  const hand = drawSmart(items, 2, () => 0);
  assert.deepEqual(hand.map((item) => item.id).sort(), ['good-a', 'good-b']);
  const filled = drawSmart(items, 4, () => 0);
  assert.equal(filled.length, 4);
  assert.ok(filled.filter((item) => item.hasDate && item.hasGps).length === 2);
  assert.equal(drawSmart(items, 0).length, 0);
});