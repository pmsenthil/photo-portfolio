import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

export const photoRoot = 'src/assets/photos'
export const slug = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
export const allowed = /\.(jpe?g|webp|png|avif)$/i
export const digest = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16)
export const human = (name) =>
  name
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+[-_ ]+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b[a-z]/g, (x) => x.toUpperCase())
const collator = new Intl.Collator('en', { numeric: true })
export async function readJSON(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT' && fallback) return fallback
    throw e
  }
}
export async function loadLibrary(root = photoRoot) {
  const profile = await readJSON(path.join(root, 'profile.json'))
  const albums = [],
    seen = new Set()
  for (const e of await fs.readdir(root, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue
    const dir = path.join(root, e.name),
      data = await readJSON(path.join(dir, 'album.json'), {})
    const key = slug(e.name)
    if (!key || seen.has(key))
      throw Error('Use a unique album folder with letters or numbers for ' + e.name)
    seen.add(key)
    const files = (await fs.readdir(dir, { withFileTypes: true }))
      .filter((f) => f.isFile() && !f.name.startsWith('.') && allowed.test(f.name))
      .map((f) => f.name)
    files.sort((a, b) => collator.compare(a, b))
    if (files.includes(data.cover)) files.unshift(...files.splice(files.indexOf(data.cover), 1))
    albums.push({
      key,
      folder: e.name,
      title: data.title || human(e.name),
      description: data.description || '',
      order: data.order ?? 9999,
      url: '/gallery/' + key + '/',
      photos: files.map((file) => {
        const props = data.pictures?.[file] || {},
          title = props.title || human(file)
        return {
          file,
          id: key + '-' + digest(file).slice(0, 10),
          title,
          alt: props.alt || title,
          caption: props.caption || '',
          place: props.place || '',
          region: props.region || '',
          camera: props.camera || '',
          sourceTitle: props.sourceTitle || '',
        }
      }),
    })
  }
  albums.sort((a, b) => a.order - b.order || collator.compare(a.title, b.title))
  return { profile, albums }
}
