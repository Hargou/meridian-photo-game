import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_BIN_MIN_YEAR, clampYear, yearBounds } from '../shared/years';

test('year bounds follow the photos in the bin', () => {
  const now = new Date().getFullYear();
  assert.deepEqual(yearBounds([], now), { minYear: EMPTY_BIN_MIN_YEAR, maxYear: now });
  assert.deepEqual(yearBounds([2016, 2011, 2016], now), { minYear: 2011, maxYear: now });
  assert.deepEqual(yearBounds([now], now), { minYear: now, maxYear: now });
  assert.deepEqual(yearBounds([2035], now), { minYear: 2035, maxYear: 2035 });
  assert.equal(clampYear(2000, 2011, now), 2011);
  assert.equal(clampYear(2014, 2011, now), 2014);
  assert.equal(clampYear(now + 4, 2011, now), now);
  assert.equal(clampYear(1990, 2016, 2016), 2016);
  assert.equal(clampYear(2016, 2016, 2016), 2016);
  assert.equal(clampYear(Number.NaN, 2016, 2016), 2016);
});
