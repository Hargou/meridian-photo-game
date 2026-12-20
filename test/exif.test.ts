import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readExif } from '../shared/exif';
import { toCleanJpeg } from '../server/image';
import { jpegWithExif } from './fixtures';

test('EXIF date and GPS are read without shifting the clock', async () => {
  const found = await readExif(await jpegWithExif());
  assert.equal(found.year, 2016);
  assert.equal(found.month, 7);
  assert.equal(found.day, 4);
  assert.equal(found.hour, 18);
  assert.equal(found.minute, 42);
  assert.ok(found.lat != null && Math.abs(found.lat - 40.4406) < 0.02);
  assert.ok(found.lng != null && Math.abs(found.lng - -79.9959) < 0.02);
});

test('a null island coordinate is treated as missing', async () => {
  const found = await readExif(await jpegWithExif(0, 0));
  assert.equal(found.lat, null);
  assert.equal(found.lng, null);
  assert.equal(found.year, 2016);
});

test('the server re-encode strips date and GPS', async () => {
  const original = await jpegWithExif();
  const clean = await toCleanJpeg(original);
  const found = await readExif(clean);
  assert.equal(found.lat, null);
  assert.equal(found.lng, null);
  assert.equal(found.year, null);
  assert.ok(clean[0] === 0xff && clean[1] === 0xd8);
});
