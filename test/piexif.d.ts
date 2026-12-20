declare module 'piexifjs' {
  interface Piexif {
    dump(obj: unknown): string;
    insert(exifBytes: string, jpegDataUrl: string): string;
    ExifIFD: Record<string, number>;
    GPSIFD: Record<string, number>;
  }
  const piexif: Piexif;
  export default piexif;
}
