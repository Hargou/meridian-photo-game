import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encode } from 'uqr';
import jsQR from 'jsqr';
import { INVITE_ORIGIN, inviteUrl } from '../shared/invite';

test('the room invite link uses the live Meridian address', () => {
  assert.equal(inviteUrl('ZXVL5'), `${INVITE_ORIGIN}/?room=ZXVL5`);
});

test('the room QR decodes to the invite link', () => {
  const url = inviteUrl('ZXVL5');
  const qr = encode(url, { ecc: 'M', border: 2 });
  const scale = 8;
  const size = qr.size * scale;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      const dark = Boolean(qr.data[y]?.[x]);
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = ((y * scale + dy) * size + (x * scale + dx)) * 4;
          const value = dark ? 22 : 255;
          pixels[i] = value;
          pixels[i + 1] = value;
          pixels[i + 2] = value;
          pixels[i + 3] = 255;
        }
      }
    }
  }
  const decoded = jsQR(pixels, size, size);
  assert.equal(decoded?.data, url);
});
