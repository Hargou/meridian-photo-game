import assert from 'node:assert/strict';
import { test } from 'node:test';
import { circularDayDiff, circularMinuteDiff, haversineKm, locationPoints, scoreGuess, scorePartial, timePoints } from '../shared/scoring';

const paris = { lat: 48.8566, lng: 2.3522 };
const london = { lat: 51.5074, lng: -0.1278 };

test('a pin on the spot scores 5,000', () => {
  assert.equal(locationPoints(0), 5000);
  assert.equal(locationPoints(0.01), 5000);
});

test('location points fall off with distance and die out across the world', () => {
  const channel = haversineKm(london, paris);
  assert.ok(channel > 300 && channel < 500, `unexpected London–Paris distance ${channel}`);
  const near = locationPoints(channel);
  assert.ok(near > 3800 && near < 4600, `unexpected regional score ${near}`);
  assert.ok(locationPoints(2000) < near);
  assert.ok(locationPoints(12000) < 30);
});

test('31 December and 1 January are a day apart, ignoring the year', () => {
  const gap = circularDayDiff(
    { year: 2016, month: 12, day: 31, hour: 0, minute: 0 },
    { year: 2019, month: 1, day: 1, hour: 0, minute: 0 },
  );
  assert.ok(gap < 1.5, String(gap));
});

test('opposite seasons are about half a year apart', () => {
  const gap = circularDayDiff(
    { year: 2020, month: 6, day: 1, hour: 0, minute: 0 },
    { year: 2020, month: 12, day: 1, hour: 0, minute: 0 },
  );
  assert.ok(gap > 150 && gap < 190, String(gap));
});

test('time wraps around midnight', () => {
  const minutes = circularMinuteDiff(
    { year: 2020, month: 1, day: 1, hour: 23, minute: 50 },
    { year: 2020, month: 1, day: 1, hour: 0, minute: 10 },
  );
  assert.equal(minutes, 20);
});

test('a perfect time scores 5,000 and a decade off scores less than a year off', () => {
  const truth = { year: 2016, month: 7, day: 4, hour: 18, minute: 42 };
  assert.equal(timePoints(truth, truth).timePoints, 5000);
  const oneYear = timePoints(truth, { ...truth, year: 2015 }).timePoints;
  const tenYears = timePoints(truth, { ...truth, year: 2006 }).timePoints;
  assert.ok(tenYears < oneYear);
  assert.ok(oneYear > 4000);
});

test('owner bonus adds 1,000 only when it is enabled and correct', () => {
  const truth = { ...paris, year: 2016, month: 7, day: 4, hour: 18, minute: 42 };
  const guess = { ...truth, ownerId: 'ava' };
  const on = scoreGuess(truth, guess, { guessOwner: true, ownerId: 'ava' });
  assert.equal(on.locationPoints, 5000);
  assert.equal(on.timePoints, 5000);
  assert.equal(on.ownerPoints, 1000);
  assert.equal(on.total, 11000);
  const wrong = scoreGuess(truth, { ...guess, ownerId: 'ben' }, { guessOwner: true, ownerId: 'ava' });
  assert.equal(wrong.ownerPoints, 0);
  assert.equal(wrong.total, 10000);
  const off = scoreGuess(truth, guess, { guessOwner: false, ownerId: 'ava' });
  assert.equal(off.total, 10000);
});

test('a partial guess scores only the parts that were touched', () => {
  const truth = { ...paris, year: 2016, month: 7, day: 4, hour: 18, minute: 42 };
  const when = { year: 2016, month: 7, day: 4, hour: 18, minute: 42 };
  const whereOnly = scorePartial(truth, { where: paris, when: null }, { guessOwner: false, ownerId: 'ava' });
  assert.equal(whereOnly.locationPoints, 5000);
  assert.equal(whereOnly.timePoints, 0);
  assert.equal(whereOnly.yearDiff, null);
  assert.equal(whereOnly.total, 5000);

  const whenOnly = scorePartial(truth, { where: null, when }, { guessOwner: false, ownerId: 'ava' });
  assert.equal(whenOnly.locationPoints, 0);
  assert.equal(whenOnly.distanceKm, null);
  assert.equal(whenOnly.timePoints, 5000);
  assert.equal(whenOnly.total, 5000);

  const both = scorePartial(truth, { where: paris, when, ownerId: 'ava' }, { guessOwner: true, ownerId: 'ava' });
  const full = scoreGuess(truth, { ...truth, ownerId: 'ava' }, { guessOwner: true, ownerId: 'ava' });
  assert.equal(both.locationPoints, full.locationPoints);
  assert.equal(both.timePoints, full.timePoints);
  assert.equal(both.ownerPoints, 1000);
  assert.equal(both.total, full.total);

  const untouched = scorePartial(truth, { where: null, when: null }, { guessOwner: true, ownerId: 'ava' });
  assert.equal(untouched.total, 0);
});
