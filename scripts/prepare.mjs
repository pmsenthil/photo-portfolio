import { loadLibrary, digest, photoRoot } from './library.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const library = await loadLibrary()
const prints = 'public/prints'
await fs.mkdir(prints, { recursive: true })
await fs.mkdir('public/fonts', { recursive: true })
await fs.mkdir('src/lib', { recursive: true })
for (const [family, style] of [
  ['newsreader', 'standard-normal'],
  ['newsreader', 'standard-italic'],
  ['instrument-sans', 'wght-normal'],
]) {
  const font = family + '-latin-' + style + '.woff2'
  await fs.copyFile(
    'node_modules/@fontsource-variable/' + family + '/files/' + font,
    'public/fonts/' + font,
  )
  await fs.copyFile(
    'node_modules/@fontsource-variable/' + family + '/LICENSE',
    'public/fonts/' + family + '-LICENSE.txt',
  )
}
// Regenerate the original Astro URLs from matching JPEGs. No duplicate files in Git.
const legacy = JSON.parse(await fs.readFile('scripts/published.json', 'utf8'))
const archive = 'public/_astro'
await fs.mkdir(archive, { recursive: true })
const used = new Set()
for (const album of library.albums)
  for (const photo of album.photos) {
    const bytes = await fs.readFile(path.join(photoRoot, album.folder, photo.file))
    const hash = digest(bytes)
    const src = sharp(bytes).rotate()
    const meta = await src.metadata()
    const { width, height } = meta.autoOrient || meta
    const sizes = []
    if (legacy[hash]) {
      for (const variant of legacy[hash]) {
        const { file, width, height } = variant
        const output = path.join(archive, file)
        let result
        try {
          result = await sharp(output).metadata()
        } catch {
          result = await src
            .clone()
            .resize({ width, height, fit: 'inside' })
            .webp({ quality: 80 })
            .toFile(output)
        }
        sizes.push([result.width, '/_astro/' + file])
      }
    } else {
      // Auto-orient before stripping metadata. Never copy private originals or GPS tags.
      const max = Math.min(width, 3600, Math.round((4000 * width) / height))
      for (const w of [400, 640, 900, 1280, 1680, 2200, 2800].filter((n) => n < max).concat(max)) {
        const file = hash + '-' + w + '.webp'
        used.add(file)
        try {
          await fs.access(path.join(prints, file))
        } catch {
          await src
            .clone()
            .resize({ width: w })
            .webp({ quality: 89, effort: 4 })
            .toFile(path.join(prints, file))
        }
        sizes.push([w, '/prints/' + file])
      }
    }
    sizes.sort((a, b) => a[0] - b[0])
    const pick = (n) => (sizes.find(([w]) => w >= n) || sizes.at(-1))[1]
    const tiny = await src
      .clone()
      .resize({ width: 28, height: 28, fit: 'inside' })
      .webp({ quality: 40 })
      .toBuffer()
    Object.assign(photo, {
      width,
      height,
      src: pick(1190),
      thumb: pick(400),
      large: pick(1650),
      full: pick(Infinity),
      srcset: sizes.map(([w, file]) => file + ' ' + w + 'w').join(', '),
      blur: 'data:image/webp;base64,' + tiny.toString('base64'),
    })
  }
for (const f of await fs.readdir(prints)) {
  if (/^[0-9a-f]{16}-\d+\.webp$/.test(f) && !used.has(f)) await fs.unlink(path.join(prints, f))
}
await fs.writeFile('src/lib/catalog.json', JSON.stringify(library, null, 2) + '\n')
console.log(
  'Prepared ' +
    library.albums.length +
    ' collections with ' +
    library.albums.flatMap((a) => a.photos).length +
    ' photographs.',
)
