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

async function jpeg(file, { lat, lng, year, tint = 0 } = {}) {
  const plain = await sharp({
    create: {
      width: 960 + tint,
      height: 640,
      channels: 3,
      background: year ? { r: 196, g: 92, b: 58 } : { r: 70 + (tint % 40), g: 96, b: 122 },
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

function watch(page, label, errors) {
  page.on('pageerror', (error) => errors.push(`${label} page: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`${label} console: ${msg.text()}`);
  });
}

async function shot(page, name, fullPage = true) {
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  shots.push(file);
  const extra = await page.evaluate(
    () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
  );
  if (extra > 1) throw new Error(`${name} overflows horizontally by ${extra}px`);
}

async function cycleFullscreen(page, testId, shotName, whileOpen) {
  const expand = page.getByTestId(`${testId}-expand`);
  await expand.scrollIntoViewIfNeeded();
  const box = await expand.boundingBox();
  if (!box || box.height < 44 || box.width < 44) throw new Error(`${testId} expand target is too small`);
  await expand.click();
  const frame = page.getByTestId(`${testId}-frame`);
  await frame.waitFor();
  await page.locator('.map-full .leaflet-tile-loaded').first().waitFor({ timeout: 8000 });
  const metrics = await frame.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      w: rect.width,
      h: rect.height,
      top: rect.top,
      left: rect.left,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      locked: document.body.classList.contains('map-lock'),
      overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
    };
  });
  if (!metrics.locked) throw new Error(`${testId} did not lock page scroll`);
  if (metrics.overflow > 1) throw new Error(`${testId} fullscreen overflows by ${metrics.overflow}px`);
  if (Math.abs(metrics.w - metrics.innerW) > 2 || Math.abs(metrics.h - metrics.innerH) > 2 || Math.abs(metrics.top) > 2 || Math.abs(metrics.left) > 2) {
    throw new Error(`${testId} fullscreen is ${Math.round(metrics.w)}×${Math.round(metrics.h)} at ${Math.round(metrics.left)},${Math.round(metrics.top)}`);
  }
  const before = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollTo(0, 400));
  const after = await page.evaluate(() => window.scrollY);
  if (Math.abs(after - before) > 1) throw new Error(`${testId} let the page scroll behind the map`);
  if (whileOpen) await whileOpen();
  if (shotName) await shot(page, shotName, false);
  const done = page.getByTestId(`${testId}-done`);
  const doneBox = await done.boundingBox();
  if (!doneBox || doneBox.height < 44 || doneBox.width < 44) throw new Error(`${testId} Done target is too small`);
  await done.click();
  await page.locator('.map-full').waitFor({ state: 'hidden' });
  await page.locator('body.map-lock').waitFor({ state: 'hidden' });
}

async function assertTap(page, testId) {
  const el = page.getByTestId(testId);
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box || box.height < 44 || box.width < 44) {
    throw new Error(`${testId} tap target ${box ? `${Math.round(box.width)}×${Math.round(box.height)}` : 'missing'}`);
  }
  if (!(await el.isEnabled())) throw new Error(`${testId} is not clickable`);
}

async function readCenter(page, testId) {
  const el = page.getByTestId(testId);
  const lat = Number(await el.getAttribute('data-lat'));
  const lng = Number(await el.getAttribute('data-lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error(`${testId} has no map center`);
  return { lat, lng };
}

async function readPin(page, testId) {
  const el = page.getByTestId(testId);
  const lat = await el.getAttribute('data-pin-lat');
  const lng = await el.getAttribute('data-pin-lng');
  if (!lat || !lng) return null;
  return { lat: Number(lat), lng: Number(lng) };
}

async function panMap(page, testId, kind) {
  const canvas = page.getByTestId(testId);
  await canvas.scrollIntoViewIfNeeded();
  await canvas.locator('.leaflet-tile-loaded').first().waitFor({ timeout: 8000 });
  const before = await readCenter(page, testId);
  const pinBefore = await readPin(page, testId);
  const box = await canvas.boundingBox();
  if (!box || box.width < 80 || box.height < 80) throw new Error(`${testId} is too small to pan`);
  const x = Math.round(box.x + 36);
  const y = Math.round(box.y + box.height * 0.62);
  if (kind === 'mouse') {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 130, y - 28, { steps: 10 });
    await page.mouse.up();
  } else {
    const client = await page.context().newCDPSession(page);
    try {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      for (let step = 1; step <= 8; step++) {
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: x + Math.round((140 * step) / 8), y: y - Math.round((36 * step) / 8), id: 1 }],
        });
      }
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await client.detach();
    }
  }
  const after = await readCenter(page, testId);
  if (Math.hypot(after.lat - before.lat, after.lng - before.lng) < 0.02) {
    throw new Error(`${testId} ${kind} pan left the center at ${before.lat.toFixed(4)},${before.lng.toFixed(4)}`);
  }
  const pinAfter = await readPin(page, testId);
  if (pinBefore == null) {
    if (pinAfter) throw new Error(`${testId} ${kind} pan dropped a pin`);
  } else if (
    !pinAfter ||
    Math.abs(pinAfter.lat - pinBefore.lat) > 0.0002 ||
    Math.abs(pinAfter.lng - pinBefore.lng) > 0.0002
  ) {
    throw new Error(`${testId} ${kind} pan moved the pin`);
  }
}

async function pickPlace(page, query, mapId) {
  const search = page.getByTestId(mapId).locator('xpath=ancestor::div[contains(@class,"map-frame")]').getByTestId('place-search');
  await search.fill(query);
  const result = page.locator('.map-results button', { hasText: query }).first();
  await result.waitFor({ timeout: 8000 });
  await result.click();
}

async function playMatch(browser, viewport, tag, { demo }) {
  const host = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const guest = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const hostPage = await host.newPage();
  const guestPage = await guest.newPage();
  const errors = [];
  watch(hostPage, `${tag} host`, errors);
  watch(guestPage, `${tag} guest`, errors);
  const dir = path.resolve('test/output');
  fs.mkdirSync(dir, { recursive: true });
  const plain = path.join(dir, `plain-${tag}.jpg`);
  const tagged = path.join(dir, `tagged-${tag}.jpg`);
  const heic = path.join(dir, `notes-${tag}.heic`);
  await jpeg(plain);
  await jpeg(tagged, { lat: 48.8584, lng: 2.2945, year: 2016 });
  fs.writeFileSync(heic, fs.readFileSync(plain));
  const batch = [];
  for (let i = 0; i < 9; i++) {
    const file = path.join(dir, `roll-${tag}-${i}.jpg`);
    await jpeg(file, { tint: i + 1 });
    batch.push(file);
  }

  try {
    const manifest = await fetch(`${base}/manifest.webmanifest`);
    if (!manifest.ok) throw new Error(`manifest ${manifest.status}`);
    const manifestBody = await manifest.json();
    if (manifestBody.display !== 'standalone' || manifestBody.name !== 'Meridian') throw new Error('manifest is not installable');
    const touch = await fetch(`${base}/apple-touch-icon.png`);
    if (!touch.ok) throw new Error(`apple touch icon ${touch.status}`);
    await hostPage.goto(base, { waitUntil: 'domcontentloaded' });
    const install = await hostPage.evaluate(() => ({
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
      apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
      capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content'),
      title: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content'),
    }));
    if (install.manifest !== '/manifest.webmanifest' || install.apple !== '/apple-touch-icon.png' || install.capable !== 'yes' || install.title !== 'Meridian') {
      throw new Error(`home screen tags missing: ${JSON.stringify(install)}`);
    }
    await hostPage.getByTestId('home-name').fill('Ava');
    await hostPage.getByRole('group', { name: 'Timer length' }).getByRole('button', { name: '45s' }).click();
    await shot(hostPage, `01-home-${tag}`);
    await assertTap(hostPage, 'create-room');
    await hostPage.getByLabel('Custom timer seconds').fill('15');
    await hostPage.getByTestId('create-room').click();
    await hostPage.getByTestId('room-code').waitFor();
    const code = (await hostPage.getByTestId('room-code').innerText()).replace(/\s+/g, '');
    if (!/^[A-Z0-9]{5}$/.test(code)) throw new Error(`unexpected room code ${code}`);

    await guestPage.goto(base, { waitUntil: 'domcontentloaded' });
    await guestPage.getByTestId('home-name').fill('Ben');
    await guestPage.getByRole('button', { name: 'Join with a code' }).click();
    await guestPage.getByTestId('room-code-input').fill(code.toLowerCase());
    await assertTap(guestPage, 'join-room');
    await guestPage.getByTestId('join-room').click();
    await guestPage.getByText('Ben · you').waitFor();
    await hostPage.getByText('Ben').waitFor();

    await hostPage.getByRole('group', { name: 'Timer' }).getByRole('button', { name: 'Off' }).click();
    await guestPage.getByText('no timer').waitFor();
    await hostPage.getByRole('group', { name: 'Timer' }).getByRole('button', { name: 'On' }).click();
    await hostPage.getByRole('group', { name: 'Timer length' }).getByRole('button', { name: '30s' }).click();
    await guestPage.getByText('30s').waitFor();
    await hostPage.getByLabel('Custom timer seconds').fill('45');
    await guestPage.getByText('45s').waitFor();
    await hostPage.locator('label.toggle', { hasText: 'Guess the owner' }).click();
    await guestPage.getByText('guess the owner').waitFor();
    await hostPage.getByTestId('room-qr').waitFor();
    const invite = await hostPage.getByTestId('invite-link').innerText();
    if (invite !== `https://meridian-production-c7d2064e.up.railway.app/?room=${code}`) {
      throw new Error(`invite link was ${invite}`);
    }
    const qrBox = await hostPage.getByTestId('room-qr').boundingBox();
    if (!qrBox || qrBox.width < 96 || qrBox.height < 96) throw new Error('room QR is too small to scan');
    await shot(hostPage, `02-lobby-${tag}`);
    const copy = hostPage.getByRole('button', { name: 'Copy code' });
    const copyBox = await copy.boundingBox();
    if (!copyBox || copyBox.height < 44) throw new Error('Copy code tap target is too small');

    await hostPage.getByText(/Select a batch first/).waitFor();
    await hostPage.locator('label.toggle', { hasText: 'Surprise draw' }).click();
    await hostPage.getByTestId('roulette-input').setInputFiles(batch);
    await hostPage.getByTestId('roulette-card').waitFor({ timeout: 15000 });
    await hostPage.getByRole('heading', { name: 'Draw 1 of 5' }).waitFor();
    const firstName = await hostPage.getByTestId('roulette-card').getAttribute('data-name');
    await shot(hostPage, `03-roulette-${tag}`);
    await assertTap(hostPage, 'roulette-skip');
    await hostPage.getByTestId('roulette-skip').click();
    await hostPage.locator(`[data-testid="roulette-card"]:not([data-name="${firstName}"])`).waitFor();
    await hostPage.getByTestId('month-8').click();
    await hostPage.getByTestId('year-slider').fill('2011');
    await pickPlace(hostPage, 'Lisbon', 'roulette-map');
    await hostPage.getByText('Place entered').waitFor();
    await hostPage.getByText('Date entered').waitFor();
    await shot(hostPage, `04-roulette-edit-${tag}`);
    await assertTap(hostPage, 'roulette-accept');
    await hostPage.getByTestId('roulette-accept').click();
    await hostPage.getByRole('heading', { name: 'Draw 2 of 5' }).waitFor();
    await hostPage.getByTestId('roulette-back').click();
    await hostPage.getByTestId('room-code').waitFor();

    await hostPage.getByTestId('photo-input').setInputFiles([plain, heic]);
    await hostPage.getByText('Needs a date').waitFor();
    await hostPage.getByText('Needs a place').waitFor();
    await hostPage.getByText(/HEIC photo this browser couldn’t convert/).waitFor();
    await hostPage.getByTestId('month-8').click();
    await hostPage.getByTestId('year-slider').fill('2011');
    await hostPage.getByTestId('review-map').locator('.leaflet-tile-loaded').first().waitFor({ timeout: 8000 });
    await panMap(hostPage, 'review-map', 'touch');
    await cycleFullscreen(hostPage, 'review-map', '', async () => {
      await panMap(hostPage, 'review-map', 'mouse');
    });
    const reviewBox = await hostPage.getByTestId('review-map').boundingBox();
    if (!reviewBox) throw new Error('review map is missing');
    await hostPage.getByTestId('review-map').click({ position: { x: Math.min(90, reviewBox.width / 2), y: Math.min(130, reviewBox.height * 0.7) } });
    if (!(await readPin(hostPage, 'review-map'))) throw new Error('tapping the review map did not drop a pin');
    await panMap(hostPage, 'review-map', 'mouse');
    await pickPlace(hostPage, 'Lisbon', 'review-map');
    await hostPage.getByText('Place entered').waitFor();
    await shot(hostPage, `05-review-${tag}`);
    await cycleFullscreen(hostPage, 'review-map', `11-review-full-${tag}`, async () => {
      await panMap(hostPage, 'review-map', 'touch');
      await hostPage.locator('.map-full .pin-chip', { hasText: 'Lisbon' }).waitFor();
    });
    await hostPage.locator('.pin-chip', { hasText: 'Lisbon' }).waitFor();
    await hostPage.getByRole('button', { name: 'Back' }).click();

    await hostPage.getByTestId('photo-input').setInputFiles(tagged);
    await hostPage.getByText('Date from camera').waitFor();
    await hostPage.getByText('Place from camera').waitFor();
    await hostPage.getByText(/Eiffel/).waitFor();
    const add = hostPage.getByRole('button', { name: 'Add 1 photo' });
    if (await add.isDisabled()) throw new Error('EXIF photo was not ready to upload');
    await add.click();
    await hostPage.getByText('2 photos').waitFor();
    await assertTap(hostPage, 'start-game');
    await hostPage.getByTestId('start-game').click();

    await guestPage.getByText('Round 1').waitFor();
    await guestPage.locator('.play-photo img').evaluate(async (img) => {
      const node = img;
      if (!node.complete) await new Promise((resolve) => node.addEventListener('load', resolve, { once: true }));
      if (!node.naturalWidth) throw new Error('round photo did not load');
    });
    const leaked = await guestPage.locator('body').innerText();
    if (/\b2016\b/.test(leaked) || leaked.includes('Eiffel')) throw new Error('truth leaked onto the guess screen');
    await guestPage.getByTestId('guess-map').locator('.leaflet-tile-loaded').first().waitFor({ timeout: 8000 });
    await panMap(guestPage, 'guess-map', 'touch');
    await guestPage.getByRole('tab', { name: 'When' }).click();
    const yearMin = await guestPage.getByTestId('year-slider').getAttribute('min');
    const yearMax = await guestPage.getByTestId('year-slider').getAttribute('max');
    const yearValue = Number(await guestPage.getByTestId('year-slider').inputValue());
    if (yearMin !== '2011') throw new Error(`Play year min is ${yearMin}, expected the earliest photo year 2011`);
    if (Number(yearMax) < new Date().getFullYear()) throw new Error(`Play year max ${yearMax} is below the current year`);
    if (yearValue < Number(yearMin) || yearValue > Number(yearMax)) throw new Error(`Play year ${yearValue} is outside ${yearMin}–${yearMax}`);
    await guestPage.getByRole('tab', { name: 'Place' }).click();
    await pickPlace(guestPage, 'Lisbon', 'guess-map');
    await panMap(guestPage, 'guess-map', 'mouse');
    await guestPage.locator('.pin-chip', { hasText: 'Lisbon' }).waitFor();
    await guest.setOffline(true);
    await guestPage.getByText('Reconnecting').waitFor({ timeout: 8000 });
    await guest.setOffline(false);
    await guestPage.getByText('Reconnecting').waitFor({ state: 'hidden', timeout: 12000 });
    await guestPage.locator('.pin-chip', { hasText: 'Lisbon' }).waitFor();
    await guestPage.getByText('Round 1').waitFor();
    await cycleFullscreen(guestPage, 'guess-map', `12-play-full-${tag}`, async () => {
      await panMap(guestPage, 'guess-map', 'touch');
      await guestPage.getByTestId('fullscreen-timer').waitFor();
      await assertTap(guestPage, 'fullscreen-lock');
      await guestPage.locator('.map-full .pin-chip', { hasText: 'Lisbon' }).waitFor();
    });
    await guestPage.locator('.pin-chip', { hasText: 'Lisbon' }).waitFor();
    await assertTap(guestPage, 'lock-guess');
    await shot(guestPage, `06-play-${tag}`);
    await guestPage.getByText('No time').waitFor({ timeout: 60000 });
    const breakdown = guestPage.getByTestId('score-breakdown');
    await breakdown.getByText('Distance', { exact: true }).waitFor();
    await breakdown.getByText('Time', { exact: true }).waitFor();
    await breakdown.getByText('Total', { exact: true }).waitFor();
    const revealText = await guestPage.locator('body').innerText();
    if (revealText.includes('No pin')) throw new Error('partial pin was not scored');
    await hostPage.getByTestId('reveal-map').waitFor();
    await hostPage.waitForTimeout(600);
    await guestPage.getByTestId('react-fire').click();
    await hostPage.locator('.reaction-float', { hasText: '🔥' }).waitFor();
    await hostPage.locator('.reveal-map .leaflet-overlay-pane path').first().waitFor({ state: 'attached' });
    await shot(hostPage, `07-reveal-${tag}`);
    await cycleFullscreen(hostPage, 'reveal-map', `13-reveal-full-${tag}`, async () => {
      await hostPage.locator('.map-full .pin-truth').waitFor();
      await hostPage.locator('.map-full .pin:not(.pin-truth)').waitFor();
    });
    await assertTap(hostPage, 'next-round');
    await hostPage.getByTestId('next-round').click();

    await hostPage.getByRole('button', { name: 'See results' }).waitFor({ timeout: 70000 });
    await hostPage.getByTestId('next-round').click();
    await hostPage.getByText('takes the table').waitFor();
    await hostPage.getByText('Closest place').waitFor();
    await hostPage.getByTestId('awards').getByText('Sharpest Eye').waitFor();
    await hostPage.getByTestId('awards').getByText('Closest Pin').waitFor();
    await hostPage.getByTestId('memories').locator('.memory').first().waitFor();
    await hostPage.getByTestId('memories').getByText(/Taken by/).first().waitFor();
    await hostPage.getByTestId('react-heart').click();
    await guestPage.locator('.reaction-float', { hasText: '❤️' }).waitFor();
    await hostPage.waitForTimeout(500);
    await shot(hostPage, `08-final-${tag}`);
    await assertTap(hostPage, 'play-again');
    await hostPage.getByTestId('play-again').click();
    await hostPage.getByTestId('room-code').waitFor();
    await guestPage.getByText('Waiting for the host to start').waitFor();

    if (demo) {
      await hostPage.getByRole('button', { name: 'Leave' }).click();
      await hostPage.getByRole('button', { name: 'Leave' }).click();
      await hostPage.getByTestId('quick-demo').waitFor();
      await hostPage.getByTestId('quick-demo').click();
      await hostPage.getByText('Round 1').waitFor();
      await hostPage.getByTestId('lock-guess').waitFor();
      for (let round = 1; round <= 5; round++) {
        await hostPage.getByText(`Round ${round}`).waitFor();
        await pickPlace(hostPage, round % 2 ? 'Paris' : 'Kyoto', 'guess-map');
        await hostPage.getByTestId('lock-guess').click();
        await hostPage.getByText('Taken by The Archive').waitFor({ timeout: 8000 });
        if (round === 1) await shot(hostPage, `09-demo-reveal-${tag}`);
        await hostPage.getByTestId('next-round').click();
      }
      await hostPage.getByText('Demo photo credits').waitFor();
      await hostPage.locator('.credits summary').click();
      await hostPage.getByRole('link').first().waitFor();
      await shot(hostPage, `10-demo-final-${tag}`);
    }

    const bad = errors.filter((error) => !/ResizeObserver|favicon|WebSocket|net::ERR_INTERNET_DISCONNECTED|Failed to fetch/i.test(error));
    if (bad.length) throw new Error(bad.join('\n'));
  } finally {
    await host.close();
    await guest.close();
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    await playMatch(browser, { width: 390, height: 844 }, '390', { demo: true });
    await playMatch(browser, { width: 375, height: 667 }, '375', { demo: false });
    console.log(`e2e ok ${shots.length} screenshots`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
