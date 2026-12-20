/**
 * Download a handful of Creative Commons / public-domain photographs from
 * Wikimedia Commons, near known landmarks, and store stripped JPEGs plus the
 * real capture date and camera GPS for the solo demo.
 */
import exifr from 'exifr';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const UA = 'MeridianPartyGame/1.0 (educational party game; local demo curation)';
const OUT = path.resolve('server/demo');
const WANT = 8;

const TARGETS = [
  { label: 'Eiffel Tower, Paris', search: 'Eiffel Tower Paris', lat: 48.85837, lng: 2.294481, radiusKm: 0.35 },
  { label: 'Sydney Opera House', search: 'Sydney Opera House', lat: -33.8568, lng: 151.2153, radiusKm: 0.4 },
  { label: 'Golden Gate Bridge, San Francisco', search: 'Golden Gate Bridge', lat: 37.8199, lng: -122.4783, radiusKm: 0.8 },
  { label: 'Fushimi Inari, Kyoto', search: 'Fushimi Inari torii', lat: 34.9671, lng: 135.7727, radiusKm: 0.45 },
  { label: 'Machu Picchu, Peru', search: 'Machu Picchu', lat: -13.1631, lng: -72.545, radiusKm: 0.8 },
  { label: 'Pyramids of Giza', search: 'Pyramids of Giza', lat: 29.9792, lng: 31.1342, radiusKm: 0.7 },
  { label: 'Taj Mahal, Agra', search: 'Taj Mahal', lat: 27.1751, lng: 78.0421, radiusKm: 0.45 },
  { label: 'Colosseum, Rome', search: 'Colosseum Rome', lat: 41.8902, lng: 12.4922, radiusKm: 0.35 },
  { label: 'Christ the Redeemer, Rio de Janeiro', search: 'Christ the Redeemer Rio', lat: -22.9519, lng: -43.2105, radiusKm: 0.45 },
  { label: 'Sagrada Família, Barcelona', search: 'Sagrada Familia', lat: 41.4036, lng: 2.1744, radiusKm: 0.35 },
  { label: 'Oia, Santorini', search: 'Oia Santorini', lat: 36.4618, lng: 25.3753, radiusKm: 0.7 },
  { label: 'Lake Louise, Canada', search: 'Lake Louise Banff', lat: 51.4254, lng: -116.1773, radiusKm: 0.8 },
];

function haversine(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function text(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function licenseOk(meta) {
  const blob = [meta?.LicenseShortName?.value, meta?.UsageTerms?.value, meta?.License?.value]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (!blob) return false;
  if (/\bnc\b|non-commercial|noncommercial|\bnd\b|no derivatives|noderivatives/.test(blob)) return false;
  if (/public domain|\bcc0\b|cc-zero/.test(blob)) return true;
  if (/cc[- ]by|attribution/.test(blob)) return true;
  return false;
}

function parseDate(meta) {
  for (const key of ['DateTimeOriginal', 'DateTime', 'DateTimeDigitized']) {
    const raw = meta?.[key]?.value;
    if (typeof raw !== 'string') continue;
    const match = raw.match(/(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})/);
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    if (year < 1975 || year > 2025 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) continue;
    return { year, month, day, hour, minute };
  }
  return null;
}

async function commons(params) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.searchParams.set('format', 'json');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Commons ${res.status}`);
  return res.json();
}

function pagesOf(data) {
  return Object.values(data?.query?.pages || {}).filter((page) => page && !page.missing && page.pageid > 0);
}

async function candidates(target) {
  const search = await commons({
    action: 'query',
    generator: 'search',
    gsrsearch: `${target.search} filetype:bitmap`,
    gsrnamespace: 6,
    gsrlimit: 20,
    prop: 'imageinfo|coordinates',
    iiprop: 'url|extmetadata|size|mime',
    iiurlwidth: 1600,
  });
  let pages = pagesOf(search);
  if (pages.length < 4) {
    const geo = await commons({
      action: 'query',
      generator: 'geosearch',
      ggscoord: `${target.lat}|${target.lng}`,
      ggsradius: Math.round(target.radiusKm * 1000),
      ggslimit: 12,
      ggsnamespace: 6,
      prop: 'imageinfo|coordinates',
      iiprop: 'url|extmetadata|size|mime',
      iiurlwidth: 1600,
    });
    pages = pages.concat(pagesOf(geo));
  }
  const scored = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const coord = page.coordinates?.[0];
    if (!info || !coord) continue;
    const mime = info.mime || '';
    if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('gif')) continue;
    const title = page.title || '';
    if (/map\b|diagram|locator|icon|logo|flag of|coat of arms|portrait|screenshot|svg|plan of|floor plan/i.test(title)) continue;
    const meta = info.extmetadata || {};
    if (!licenseOk(meta)) continue;
    const when = parseDate(meta);
    if (!when) continue;
    const dist = haversine(coord.lat, coord.lon, target.lat, target.lng);
    if (dist > Math.max(target.radiusKm, 1.2)) continue;
    const width = info.thumbwidth || info.width || 0;
    const height = info.thumbheight || info.height || 0;
    if (width < 900 || height < 600) continue;
    const ratio = width / height;
    if (ratio < 0.6 || ratio > 2.05) continue;
    const url = info.thumburl || info.url;
    if (!url) continue;
    const hay = `${title} ${text(meta.ImageDescription?.value)} ${text(meta.ObjectName?.value)}`.toLowerCase();
    const tokens = target.search.toLowerCase().split(/\s+/);
    const hits = tokens.filter((token) => token.length > 3 && hay.includes(token)).length;
    const score = hits * 5 + (meta.DateTimeOriginal ? 3 : 0) + (dist < 0.4 ? 2 : 0) + Math.min(width, 2000) / 1000;
    scored.push({
      title,
      url,
      dist,
      score,
      when,
      lat: coord.lat,
      lng: coord.lon,
      author: text(meta.Artist?.value) || 'Wikimedia Commons contributor',
      license: text(meta.LicenseShortName?.value) || 'CC',
      source: `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      objectName: text(meta.ObjectName?.value) || title.replace(/^File:/, ''),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

fs.mkdirSync(OUT, { recursive: true });
for (const entry of fs.readdirSync(OUT)) {
  if (entry.endsWith('.jpg') || entry === 'manifest.json') fs.unlinkSync(path.join(OUT, entry));
}

const photos = [];
const seen = new Set();
for (const target of TARGETS) {
  if (photos.length >= WANT) break;
  process.stdout.write(`\n${target.label}… `);
  try {
    const list = await candidates(target);
    let saved = false;
    for (const item of list) {
      if (seen.has(item.source)) continue;
      try {
        const original = await download(item.url);
        const jpeg = await sharp(original, { failOn: 'none' })
          .rotate()
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 76, mozjpeg: true })
          .toBuffer();
        const leftover = await exifr.parse(jpeg, { gps: true, mergeOutput: true }).catch(() => null);
        if (leftover?.latitude || leftover?.DateTimeOriginal) {
          console.log('metadata survived transcode, skipping');
          continue;
        }
        if (jpeg.length < 25_000) continue;
        const file = `${String(photos.length + 1).padStart(2, '0')}.jpg`;
        fs.writeFileSync(path.join(OUT, file), jpeg);
        photos.push({
          file,
          title: item.objectName.slice(0, 140),
          author: item.author.slice(0, 160),
          license: item.license.slice(0, 80),
          source: item.source,
          placeName: target.label,
          lat: Number(item.lat.toFixed(6)),
          lng: Number(item.lng.toFixed(6)),
          ...item.when,
        });
        seen.add(item.source);
        console.log(`ok ${file} ${item.when.year}-${item.when.month}-${item.when.day} ${item.license} (${Math.round(jpeg.length / 1024)} KB)`);
        saved = true;
        break;
      } catch (error) {
        console.log(`candidate failed: ${error.message}`);
      }
    }
    if (!saved) console.log('no usable photo');
  } catch (error) {
    console.log(`search failed: ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));
}

if (photos.length < 5) {
  console.error(`Only found ${photos.length} photos; need at least 5.`);
  process.exit(1);
}

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ photos }, null, 2));
console.log(`\nSaved ${photos.length} demo photos.`);
