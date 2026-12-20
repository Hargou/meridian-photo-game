import assert from 'node:assert/strict';
import { test } from 'node:test';
import piexif from 'piexifjs';
import sharp from 'sharp';
import { combineExif, decimalFromGps, foundFromExifReaderTags, foundFromExifrData, readExif } from '../shared/exif';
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

test('raw GPS degrees, minutes, and seconds become a signed decimal', () => {
  const lat = decimalFromGps([[40, 1], [26, 1], [2616, 100]], 'N');
  const lng = decimalFromGps([[79, 1], [59, 1], [4524, 100]], { value: ['W'], description: 'West longitude' });
  assert.ok(lat != null && Math.abs(lat - 40.4406) < 0.001);
  assert.ok(lng != null && Math.abs(lng - -79.9959) < 0.001);
  assert.ok(Math.abs((decimalFromGps('41,45.32N') ?? 0) - 41.755333) < 0.001);
  const pair = foundFromExifrData({
    DateTimeOriginal: '2016:07:04 18:42:11',
    GPSLatitude: [[40, 1], [26, 1], [2616, 100]],
    GPSLatitudeRef: 'N',
    GPSLongitude: [[79, 1], [59, 1], [4524, 100]],
    GPSLongitudeRef: 'W',
  });
  assert.equal(pair.year, 2016);
  assert.ok(pair.lat != null && Math.abs(pair.lat - 40.4406) < 0.001);
  assert.ok(pair.lng != null && pair.lng < 0);
});

test('a parser that only finds one field does not wipe the other', () => {
  const merged = combineExif(
    { year: 2016, month: 7, day: 4, hour: 18, minute: 42, lat: null, lng: null },
    { year: null, month: null, day: null, hour: null, minute: null, lat: 41.75, lng: -88.15 },
  );
  assert.equal(merged.year, 2016);
  assert.equal(merged.minute, 42);
  assert.equal(merged.lat, 41.75);
  assert.equal(merged.lng, -88.15);
  const fromReader = foundFromExifReaderTags({
    gps: { Latitude: 40.4406, Longitude: -79.9959 },
    exif: { DateTimeOriginal: { description: '2016:07:04 18:42:11', value: ['2016:07:04 18:42:11'] } },
  });
  assert.equal(fromReader.hour, 18);
  assert.ok(fromReader.lng != null && fromReader.lng < 0);
});

test('ExifReader supplies GPS and a date when exifr cannot see them', async () => {
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="41,45.32N" exif:GPSLongitude="88,8.90W" exif:DateTimeOriginal="2019-03-12T15:04:00"/>
</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const payload = Buffer.from(`http://ns.adobe.com/xap/1.0/\0${xmp}`, 'utf8');
  const len = payload.length + 2;
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1, (len >> 8) & 0xff, len & 0xff]),
    payload,
    Buffer.from([0xff, 0xd9]),
  ]);
  const found = await readExif(jpeg);
  assert.equal(found.year, 2019);
  assert.equal(found.month, 3);
  assert.equal(found.day, 12);
  assert.equal(found.hour, 15);
  assert.equal(found.minute, 4);
  assert.ok(found.lat != null && Math.abs(found.lat - 41.7553) < 0.01);
  assert.ok(found.lng != null && Math.abs(found.lng - -88.1483) < 0.01);

  const plain = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 40, b: 60 } } }).jpeg().toBuffer();
  const dated = piexif.insert(
    piexif.dump({ '0th': {}, Exif: { [piexif.ExifIFD.DateTimeOriginal]: '2014:05:06 07:08:09' } }),
    `data:image/jpeg;base64,${plain.toString('base64')}`,
  );
  const withDate = Buffer.from(dated.split(',')[1], 'base64');
  const segment = jpeg.subarray(2, jpeg.length - 2);
  const merged = Buffer.concat([withDate.subarray(0, 2), segment, withDate.subarray(2)]);
  const both = await readExif(merged);
  assert.equal(both.year, 2014);
  assert.equal(both.hour, 7);
  assert.ok(both.lat != null && Math.abs(both.lat - 41.7553) < 0.01);
  assert.ok(both.lng != null && both.lng < 0);

  const ftyp = Buffer.alloc(80);
  ftyp.writeUInt32BE(80, 0);
  ftyp.write('ftyp', 4);
  ftyp.write('heic', 8);
  const missed = await readExif(ftyp);
  assert.equal(missed.lat, null);
  assert.equal(missed.year, null);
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
