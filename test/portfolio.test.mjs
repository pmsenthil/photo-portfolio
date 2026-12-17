import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, access } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { loadLibrary } from '../scripts/library.mjs'

const { albums, profile } = await loadLibrary()
const built = JSON.parse(await readFile('src/lib/catalog.json'))
const pages = (await readdir('dist', { recursive: true })).filter((f) => f.endsWith('.html'))
test('All original pages and generated collections are reachable', async () => {
  const urls = [
    '/',
    '/gallery/landscapes/',
    '/gallery/portraits/',
    '/gallery/street/',
    '/gallery/birds/',
    '/about/',
    '/places/',
    '/contact/',
    '/gallery/',
    ...albums.map((a) => a.url),
  ]
  for (const url of urls) {
    const html = await readFile(path.join('dist', url, 'index.html'), 'utf8')
    assert.ok(html.includes(profile.brand.replace(/_+/g, ' '))) // shown with spaces
    assert.ok(html.includes('© ' + new Date().getFullYear() + ' ' + profile.name + '.'))
    assert.ok(html.includes('mailto:' + profile.email))
    assert.equal(html.match(/<h1[ >]/g).length, 1)
  }
})
test('HTML links, IDs, controls and scripts resolve within the static build', async () => {
  for (const file of pages) {
    const html = await readFile('dist/' + file, 'utf8')
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    assert.equal(new Set(ids).size, ids.length, file + ' duplicates an ID')
    for (const [, id] of html.matchAll(/aria-controls="([^"]+)"/g))
      assert.ok(ids.includes(id), file + ' is missing ' + id)
    for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      const [route, anchor] = url.split('#')
      const name = path.join('dist', route, route.endsWith('/') ? 'index.html' : '')
      await access(name)
      if (anchor) assert.ok((await readFile(name, 'utf8')).includes('id="' + anchor + '"'))
    }
    assert.equal(
      /<script(?![^>]*src=)(?![^>]*type="application\/ld\+json")[^>]*>/.test(html), // search-engine data blocks never run
      false,
      'Inline script conflicts with the existing policy',
    )
    for (const [, attrs] of html.matchAll(/<img ([^>]+)>/g)) assert.match(attrs, /\balt(="|\s|$)/)
  }
})
test('All archived Astro renditions remain byte-identical', async () => {
  const files = JSON.parse(await readFile('test/published-sha256.json'))
  assert.equal(Object.keys(files).length, 21)
  for (const [file, sha] of Object.entries(files)) {
    const bytes = await readFile('dist/_astro/' + file)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, file)
  }
})
test('The case of an album folder does not hide its photographs', async () => {
  const birds = built.albums.find((a) => a.url === '/gallery/birds/')
  assert.equal(birds.folder, 'Birds')
  const jay = birds.photos.find((p) => p.file === '01_Arizona_BlueJay.jpg')
  assert.ok(jay)
  const gallery = await readFile('dist/gallery/birds/index.html', 'utf8')
  assert.ok(gallery.includes(jay.full))
  assert.ok((await readFile('dist/index.html', 'utf8')).includes(jay.full))
})
test('Responsive files match the listed sizes and aspect ratios', async () => {
  for (const a of built.albums)
    for (const p of a.photos) {
      assert.ok(p.alt && p.title)
      for (const rendition of p.srcset.split(', ')) {
        const [url, width] = rendition.split(' ')
        const img = await sharp('dist' + url).metadata()
        assert.equal(img.width + 'w', width)
        assert.ok(Math.abs(img.height - (img.width / p.width) * p.height) < 2)
        assert.ok(!img.exif)
      }
    }
})
test('The editor and private library stay out of the hosted files', () => {
  for (const p of ['_studio', 'studio', 'photos', 'src', 'scripts', '.git'])
    assert.ok(!existsSync('dist/' + p))
})
