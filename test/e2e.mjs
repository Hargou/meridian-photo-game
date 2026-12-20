import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';
import piexif from 'piexifjs';

const base = process.env.BASE_URL || 'http://127.0.0.1:8787';
const out = '/opt/cursor/artifacts/meridian';
fs.mkdirSync(out, { recursive: true });
const shots = [];

function dms(value) {
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = Math.round((minFloat - min) * 60 * 100);
  return [
    [deg, 1],
    [min, 1],
    [sec, 100],
  ];
}

async function jpeg(file, { lat, lng, year } = {}) {
  const plain = await sharp({
    create: {
      width: 960,
      height: 640,
      channels: 3,
      background: year ? { r: 196, g: 92, b: 58 } : { r: 70, g: 96, b: 122 },
    },
  })
    .jpeg()
    .toBuffer();
  if (lat == null) {
    fs.writeFileSync(file, plain);
    return;
  }
  const exif = piexif.dump({
    '0th': {},
    Exif: { [piexif.ExifIFD.DateTimeOriginal]: '2016:07:04 18:42:11' },
    GPS: {
      [piexif.GPSIFD.GPSLatitudeRef]: lat >= 0 ? 'N' : 'S',
      [piexif.GPSIFD.GPSLatitude]: dms(lat),
      [piexif.GPSIFD.GPSLongitudeRef]: lng >= 0 ? 'E' : 'W',
      [piexif.GPSIFD.GPSLongitude]: dms(lng),
    },
  });
  const inserted = piexif.insert(exif, `data:image/jpeg;base64,${plain.toString('base64')}`);
  fs.writeFileSync(file, Buffer.from(inserted.split(',')[1], 'base64'));
}

function watch(page, label) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`${label}: ${error.message}`));
  return errors;
}

async function shot(page, name) {
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  shots.push(file);
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (extra > 2) throw new Error(`${name} overflows horizontally by ${extra}px`);
}

async function pickPlace(page, query, mapId) {
  const search = page.getByTestId(mapId).locator('xpath=ancestor::div[contains(@class,"map-frame")]').getByTestId('place-search');
  await search.fill(query);
  const result = page.locator('.map-results button', { hasText: query }).first();
  await result.waitFor({ timeout: 5000 });
  await result.click();
}

async function main() {
  const dir = path.resolve('test/output');
  fs.mkdirSync(dir, { recursive: true });
  const plain = path.join(dir, 'plain.jpg');
  const tagged = path.join(dir, 'tagged.jpg');
  const heic = path.join(dir, 'notes.heic');
  await jpeg(plain);
  await jpeg(tagged, { lat: 48.8584, lng: 2.2945 });
  fs.writeFileSync(heic, fs.readFileSync(plain));
  const batch = [];
  for (let i = 0; i < 9; i++) {
    const file = path.join(dir, `roll-${i}.jpg`);
    await jpeg(file);
    batch.push(file);
  }

  const browser = await chromium.launch({ headless: true });
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const host = await browser.newContext(phone);
  const guest = await browser.newContext(phone);
  const hostPage = await host.newPage();
  const guestPage = await guest.newPage();
  const errors = [...watch(hostPage, 'host'), ...watch(guestPage, 'guest')];

  try {
    await hostPage.goto(base, { waitUntil: 'domcontentloaded' });
    await hostPage.getByTestId('home-name').fill('Ava');
    await shot(hostPage, '01-home-mobile');
    await hostPage.getByRole('button', { name: 'How scoring works' }).click();
    await hostPage.getByRole('dialog').waitFor();
    await shot(hostPage, '02-scoring-mobile');
    await hostPage.getByRole('button', { name: 'Got it' }).click();
    await hostPage.getByTestId('create-room').click();
    await hostPage.getByTestId('room-code').waitFor();
    const code = (await hostPage.getByTestId('room-code').innerText()).replace(/\s+/g, '');
    if (!/^[A-Z0-9]{5}$/.test(code)) throw new Error(`unexpected room code ${code}`);
    await shot(hostPage, '03-lobby-mobile');

    await hostPage.getByTestId('photo-input').setInputFiles(batch);
    await hostPage.getByRole('heading', { name: `${batch.length} photos selected.` }).waitFor();
    await shot(hostPage, '04-roulette-mobile');
    await hostPage.getByRole('button', { name: 'Pick 5 at random' }).click();
    await hostPage.getByRole('heading', { name: 'Check the date and the place.' }).waitFor();
    await hostPage.getByText('5 still need a fix').waitFor();
    await hostPage.getByRole('button', { name: 'Back' }).click();
    await hostPage.getByTestId('room-code').waitFor();

    await hostPage.getByTestId('photo-input').setInputFiles([plain, heic]);
    await hostPage.getByText('Needs a date').waitFor();
    await hostPage.getByText('Needs a place').waitFor();
    await hostPage.getByText(/HEIC photo this browser couldn’t convert/).waitFor();
    await shot(hostPage, '05-review-missing-mobile');
    await hostPage.getByTestId('month-8').click();
    await hostPage.getByTestId('year-slider').fill('2011');
    await pickPlace(hostPage, 'Lisbon', 'review-map');
    await hostPage.getByText('Place entered').waitFor();
    await hostPage.getByText('Date entered').waitFor();
    await shot(hostPage, '06-review-fixed-mobile');
    await hostPage.getByRole('button', { name: 'Back' }).click();

    await hostPage.getByTestId('photo-input').setInputFiles(tagged);
    await hostPage.getByText('Date from camera').waitFor();
    await hostPage.getByText('Place from camera').waitFor();
    await hostPage.getByText(/Eiffel/).waitFor();
    const add = hostPage.getByRole('button', { name: 'Add 1 photo' });
    if (await add.isDisabled()) throw new Error('EXIF photo was not ready to upload');
    await shot(hostPage, '07-review-exif-mobile');
    await add.click();
    await hostPage.getByTestId('start-game').waitFor();
    await hostPage.locator('.thumb img').waitFor();

    await guestPage.goto(base, { waitUntil: 'domcontentloaded' });
    await guestPage.getByTestId('home-name').fill('Ben');
    await guestPage.getByRole('button', { name: 'Join with a code' }).click();
    await guestPage.getByTestId('room-code-input').fill(code.toLowerCase());
    await guestPage.getByTestId('join-room').click();
    await guestPage.getByText('Ben · you').waitFor();
    await hostPage.getByText('Ben').waitFor();
    await shot(hostPage, '08-lobby-two-mobile');

    await hostPage.getByRole('group', { name: 'Timer' }).getByRole('button', { name: 'None' }).click();
    await hostPage.locator('.toggle').click();
    await guestPage.getByText('no timer').waitFor();
    await guestPage.getByText('guess the owner').waitFor();
    await hostPage.getByTestId('start-game').click();

    await guestPage.getByText('Round 1').waitFor();
    await guestPage.locator('.play-photo img').evaluate(async (img) => {
      const node = img;
      if (!node.complete) await new Promise((resolve) => node.addEventListener('load', resolve, { once: true }));
      if (!node.naturalWidth) throw new Error('round photo did not load');
    });
    const leaked = await guestPage.locator('body').innerText();
    if (leaked.includes('2016') || leaked.includes('Eiffel')) throw new Error('truth leaked onto the guess screen');
    await shot(guestPage, '09-guess-mobile');
    await pickPlace(guestPage, 'Lisbon', 'guess-map');
    await guestPage.getByRole('tab', { name: 'When' }).click();
    await guestPage.getByTestId('year-slider').fill('1998');
    await guestPage.getByTestId('month-3').click();
    await guestPage.getByRole('tab', { name: 'Who' }).click();
    await guestPage.getByRole('button', { name: 'Ava', exact: true }).click();
    await guestPage.setViewportSize({ width: 1280, height: 800 });
    await guestPage.getByRole('tab', { name: 'Place' }).click();
    await shot(guestPage, '10-guess-desktop');
    await guestPage.getByTestId('lock-guess').click();
    await guestPage.getByText('Locked in').waitFor();
    await hostPage.getByText('Locked in').waitFor();
    await shot(hostPage, '11-spectator-mobile');

    await hostPage.getByText('Taken by Ava').waitFor({ timeout: 8000 });
    await guestPage.getByText('Taken by Ava').waitFor();
    await hostPage.getByText('2016').waitFor();
    await hostPage.getByTestId('reveal-map').waitFor();
    await hostPage.waitForTimeout(800);
    await shot(hostPage, '12-reveal-mobile');
    await guestPage.setViewportSize({ width: 1280, height: 800 });
    await shot(guestPage, '13-reveal-desktop');
    await hostPage.getByTestId('next-round').click();
    await hostPage.getByText('takes the table').waitFor();
    await hostPage.getByText('Closest place').waitFor();
    await hostPage.getByText('Closest time').waitFor();
    await hostPage.waitForTimeout(800);
    await shot(hostPage, '14-final-mobile');
    await hostPage.setViewportSize({ width: 1280, height: 800 });
    await shot(hostPage, '15-final-desktop');
    await hostPage.setViewportSize({ width: 390, height: 844 });
    await hostPage.getByTestId('play-again').click();
    await hostPage.getByTestId('room-code').waitFor();
    await guestPage.getByText('Waiting for the host to start').waitFor();

    await hostPage.getByRole('button', { name: 'Leave' }).click();
    await hostPage.getByRole('button', { name: 'Leave' }).click();
    await hostPage.getByTestId('quick-demo').waitFor();
    await hostPage.getByTestId('quick-demo').click();
    await hostPage.getByText('Round 1').waitFor();
    await hostPage.getByTestId('lock-guess').waitFor();
    const rounds = 5;
    for (let round = 1; round <= rounds; round++) {
      await hostPage.getByText(`Round ${round}`).waitFor();
      await pickPlace(hostPage, round % 2 ? 'Paris' : 'Kyoto', 'guess-map');
      await hostPage.getByTestId('lock-guess').click();
      await hostPage.getByText('Taken by The Archive').waitFor({ timeout: 8000 });
      if (round === 1) await shot(hostPage, '16-demo-reveal-mobile');
      await hostPage.getByTestId('next-round').click();
    }
    await hostPage.getByText('Demo photo credits').waitFor();
    await hostPage.locator('.credits summary').click();
    await hostPage.getByRole('link').first().waitFor();
    await shot(hostPage, '17-demo-final-mobile');

    const bad = errors.filter((error) => !/ResizeObserver|favicon/i.test(error));
    if (bad.length) throw new Error(bad.join('\n'));
    console.log(`e2e ok ${shots.length} screenshots`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
