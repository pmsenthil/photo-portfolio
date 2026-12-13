// Local-only editor and read-only static preview. No editor endpoints are built into dist.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import sharp from 'sharp'
import { slug, readJSON, loadLibrary, allowed, human, photoRoot } from '../scripts/library.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))
process.chdir(project)
process.env.ASTRO_TELEMETRY_DISABLED = '1'
const port = Number(process.env.STUDIO_PORT || 4380)
const host = '127.0.0.1:' + port,
  origin = 'http://' + host
const type = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
}
const run = promisify(execFile)
async function build() {
  await run(process.execPath, ['scripts/prepare.mjs'])
  await run(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'])
}
const clean = (v) => (typeof v === 'string' ? v.trim().slice(0, 3500) : '')
const invalid = (msg) => {
  throw Object.assign(new Error(msg), { public: true })
}
async function update(data, upload) {
  const { albums, profile } = await loadLibrary()
  const album = albums.find((a) => a.key === data.key)
  if (!album && !['create', 'profile'].includes(data.action)) invalid('Choose an album first.')
  let file, folder, value, old, created
  if (data.action === 'profile') {
    const email = clean(data.email),
      bio = clean(data.bio)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !bio)
      invalid('Enter a biography and a valid email address.')
    file = path.join(photoRoot, 'profile.json')
    value = { ...profile, email, bio, tagline: clean(data.tagline) || profile.tagline }
  } else if (data.action === 'create') {
    const title = clean(data.title),
      key = slug(title)
    if (!key || albums.some((a) => a.key === key)) invalid('Use a new album name with letters or numbers.')
    folder = path.join(photoRoot, key)
    await fs.mkdir(folder)
    file = path.join(folder, 'album.json')
    value = {
      title,
      description: clean(data.description),
      order: Math.max(0, ...albums.map((a) => a.order)) + 1,
      pictures: {},
    }
  } else {
    folder = path.join(photoRoot, album.folder)
    file = path.join(folder, 'album.json')
    value = await readJSON(file, { title: album.title, description: album.description })
    value.pictures ||= {}
    if (data.action === 'album') {
      value.title = clean(data.title) || album.title
      value.description = clean(data.description)
    } else if (data.action === 'picture' || data.action === 'upload') {
      let name = album.photos.find((p) => p.file === data.file)?.file
      if (data.action === 'upload') {
        if (!upload || typeof data.file !== 'string' || !allowed.test(data.file))
          invalid('Choose a JPG, PNG, WebP or AVIF file.')
        const ext = path.extname(data.file)
        const base = slug(path.basename(data.file, ext)) || 'photograph'
        name = base + '.webp'
        if (album.photos.some((p) => slug(path.parse(p.file).name) === base))
          invalid('That filename already exists. Rename your new photo first.')
        const meta = await sharp(upload)
          .metadata()
          .catch(() => null)
        if (!meta || !['jpeg', 'png', 'webp', 'heif', 'avif'].includes(meta.format) || meta.pages > 1)
          invalid('This photograph could not be read. Try a single JPG, PNG, WebP or AVIF image.')
        const target = path.join(folder, name)
        // Store only a web copy. Sharp auto-orients and drops EXIF, IPTC and GPS data.
        const copy = await sharp(upload)
          .rotate()
          .resize({
            width: 2500,
            height: 2500,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 95, effort: 5 })
          .toBuffer()
        await fs.writeFile(target, copy, { flag: 'wx' })
        created = target
      }
      if (!name) invalid('That photograph is no longer in this folder.')
      const props = value.pictures[name] || {}
      for (const field of ['title', 'caption', 'alt', 'camera', 'place', 'region'])
        props[field] = clean(data[field])
      props.title ||= human(name)
      value.pictures[name] = props
      if (data.cover || (!album.photos.length && data.action === 'upload')) value.cover = name
      else if (album.photos.length) {
        const current = album.photos[0].file
        value.cover =
          data.action === 'picture' && current === name && album.photos.length > 1
            ? album.photos[1].file
            : current
      }
    } else invalid('Unknown edit.')
  }
  try {
    old = await fs.readFile(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    await fs.writeFile(file, JSON.stringify(value, null, 2) + '\n')
    await build()
  } catch (err) {
    if (old) await fs.writeFile(file, old)
    else await fs.unlink(file).catch(() => {})
    if (created) await fs.unlink(created).catch(() => {})
    if (data.action === 'create') await fs.rmdir(folder).catch(() => {})
    await build().catch(console.error)
    throw err
  }
  return data.action === 'create' ? slug(value.title) : album?.key
}
const routeIsEditor = (req) => req.url.startsWith('/_studio/')
const state = async () => readJSON('src/lib/catalog.json')
let saving = false
const server = http.createServer(async (req, res) => {
  const send = (code, body, mime = 'text/plain; charset=utf-8') => {
    res.writeHead(code, {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'",
    })
    res.end(body)
  }
  const json = (n, data) => send(n, JSON.stringify(data), 'application/json')
  try {
    if (req.headers.host !== host) return send(403, 'Local access only')
    const url = new URL(req.url, origin),
      route = decodeURIComponent(url.pathname)
    if (route === '/_studio/library' && req.method === 'GET') return json(200, await state())
    if (route === '/_studio/save' && req.method === 'POST') {
      if (req.headers.origin !== origin || req.headers['x-studio'] !== 'local')
        return send(403, 'Local access only')
      if (saving) return json(409, { error: 'One update is in progress. Please wait.' })
      saving = true
      try {
        let size = 0
        const chunks = []
        for await (const chunk of req) {
          if ((size += chunk.length) > 80 * 1024 * 1024) invalid('Choose an image under 80 MB.')
          chunks.push(chunk)
        }
        const request = new Request(origin + route, {
          method: 'POST',
          headers: { 'Content-Type': req.headers['content-type'] },
          body: Buffer.concat(chunks),
        })
        const form = await request.formData()
        const data = JSON.parse(String(form.get('values')))
        const file = form.get('upload')
        const active = await update(data, file ? Buffer.from(await file.arrayBuffer()) : null)
        return json(200, { active, library: await state() })
      } finally {
        saving = false
      }
    }
    if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'Use GET')
    const edit = {
      '/_studio/': 'index.html',
      '/_studio/index.html': 'index.html',
      '/_studio/editor.js': 'editor.js',
      '/_studio/editor.css': 'editor.css',
    }[route]
    let file
    if (edit) file = path.join('studio', edit)
    else {
      if (route.split('/').some((s) => s === '..' || s.startsWith('.'))) return send(404, 'Not found')
      file = path.join('dist', route)
      if ((await fs.stat(file)).isDirectory()) {
        if (!route.endsWith('/')) {
          res.writeHead(308, { location: url.pathname + '/' + url.search })
          return res.end()
        }
        file = path.join(file, 'index.html')
      }
    }
    const mime = type[path.extname(file)]
    if (!mime) return send(404, 'Not found')
    send(200, await fs.readFile(file), mime)
  } catch (e) {
    if (e.code === 'ENOENT' && req.method === 'GET' && !routeIsEditor(req))
      return send(404, await fs.readFile('dist/404.html'), 'text/html')
    if (!e.public) console.error(e)
    json(400, {
      error: e.public ? e.message : 'Could not save this edit. Check the terminal and try again.',
    })
  }
})
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE')
    console.error('This local port is busy. If Studio is running, use ' + origin + '/_studio/')
  else console.error(e)
  process.exitCode = 1
})
if (!process.argv.includes('--built')) await build()
server.listen(port, '127.0.0.1', () => {
  console.log('Preview ' + origin + '/\nEditor  ' + origin + '/_studio/\nPress Ctrl+C here to stop.')
  if (process.argv.includes('--open') && process.platform === 'darwin')
    spawn('open', [origin + (process.argv.at(-1) === '/' ? '/' : '/_studio/')])
})
