import piexif from 'piexifjs';
import sharp from 'sharp';

function dms(value: number): [number, number][] {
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

export async function jpegWithExif(lat = 40.4406, lng = -79.9959, tint = 0): Promise<Buffer> {
  const plain = await sharp({
    create: { width: 48 + (tint % 40), height: 32 + (tint % 17), channels: 3, background: { r: 30 + (tint % 80), g: 40 + (tint % 90), b: 140 } },
  })
    .jpeg()
    .toBuffer();
  const exif = piexif.dump({
    '0th': {},
    Exif: { [piexif.ExifIFD.DateTimeOriginal]: '2016:07:04 18:42:11' },
    GPS: {
      [piexif.GPSIFD.GPSVersionID]: [2, 2, 0, 0],
      [piexif.GPSIFD.GPSLatitudeRef]: lat >= 0 ? 'N' : 'S',
      [piexif.GPSIFD.GPSLatitude]: dms(lat),
      [piexif.GPSIFD.GPSLongitudeRef]: lng >= 0 ? 'E' : 'W',
      [piexif.GPSIFD.GPSLongitude]: dms(lng),
    },
  });
  const inserted = piexif.insert(exif, `data:image/jpeg;base64,${plain.toString('base64')}`);
  return Buffer.from(inserted.split(',')[1], 'base64');
}
