import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Credit, PhotoMeta } from '../shared/types';
import { GameError } from './errors';

export interface DemoSeed {
  buffer: Buffer;
  meta: PhotoMeta;
  credit: Credit;
}

let cache: DemoSeed[] | null = null;

export function loadDemoSeeds(): DemoSeed[] {
  if (cache) return cache;
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'demo');
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new GameError(503, 'Demo photos are not available.');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    photos?: {
      file: string;
      title?: string;
      author?: string;
      license?: string;
      source?: string;
      placeName?: string;
      lat: number;
      lng: number;
      year: number;
      month: number;
      day: number;
      hour: number;
      minute: number;
    }[];
  };
  const photos = manifest.photos ?? [];
  if (photos.length < 1) throw new GameError(503, 'Demo photos are not available.');
  cache = photos.map((photo) => {
    const buffer = fs.readFileSync(path.join(dir, path.basename(photo.file)));
    return {
      buffer,
      meta: {
        year: photo.year,
        month: photo.month,
        day: photo.day,
        hour: photo.hour,
        minute: photo.minute,
        lat: photo.lat,
        lng: photo.lng,
        placeName: photo.placeName || '',
      },
      credit: {
        title: photo.title || 'Untitled photograph',
        author: photo.author || 'Unknown',
        license: photo.license || '',
        source: photo.source || '',
      },
    };
  });
  return cache;
}
