import type { ImageMetadata } from 'astro';

// Finds every image in src/assets/photos/<album>/ at build time
const files = import.meta.glob<{ default: ImageMetadata }>(
  '/src/assets/photos/**/*.{jpg,jpeg,png,webp,avif,JPG,JPEG,PNG}',
  { eager: true },
);

export interface Photo {
  src: ImageMetadata;
  album: string;
  name: string;
  alt: string;
}

const toAlt = (name: string) =>
  name.replace(/[-_]+/g, ' ').replace(/^\d+\s*/, '').trim() || 'Photograph';

export const allPhotos: Photo[] = Object.entries(files)
  .map(([path, mod]) => {
    const parts = path.split('/');
    const file = parts[parts.length - 1];
    const name = file.replace(/\.[^.]+$/, '');
    return { src: mod.default, album: parts[parts.length - 2], name, alt: toAlt(name) };
  })
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

export const photosIn = (album: string) => allPhotos.filter((p) => p.album === album);
