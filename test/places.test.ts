import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePin, searchPlaces } from '../shared/places';

test('city search understands aliases and landmarks', () => {
  assert.equal(searchPlaces('nyc')[0]?.name, 'New York, United States');
  assert.match(searchPlaces('eiffel')[0]?.name ?? '', /Eiffel/);
  assert.equal(searchPlaces('lisbon')[0]?.name, 'Lisbon, Portugal');
  assert.equal(searchPlaces('a').length, 0);
});

test('a pin near a landmark is named, and the middle of the ocean is not', () => {
  assert.match(describePin(48.8584, 2.2945), /Eiffel/);
  assert.equal(describePin(0, -30), '');
});
