import { DurableObject } from 'cloudflare:workers'
import { renderPage } from '../.online/server/entry.mjs'
import catalog from '../src/lib/catalog.json'
import editor from '../.online/editor.json'
import { Access, prod, isLocal } from './access.mjs'
import { reject, applyChange, visibleLibrary, validatePublication, parseUpload } from './library.mjs'
import { Bookings, today } from './booking.mjs'
import { Visits, BOT } from './visits.mjs'
import { HumanCheck } from './humancheck.mjs'
import { calendarFile } from './calendar.mjs'
import { Mailer, bookingMessage } from './mail.mjs'
import { Geocoder } from './geocode.mjs'

const safe = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; upgrade-insecure-requests",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=(), browsing-topics=()',
  'X-Permitted-Cross-Domain-Policies': 'none',
}
const privateHeaders = {
  ...safe,
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
}
const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { ...privateHeaders, ...headers } })
const missing = () => new Response('Page not found.', { status: 404, headers: privateHeaders })
const api = '/studio/api/',
  preview = '/studio/preview/',
  bookApi = '/book/api/'
const routePattern = /^\/(?:about\/|contact\/|places\/|book\/|gallery\/(?:[a-z0-9-]+\/)?)?$/
const isPage = (path) => routePattern.test(path)
// IndexNow lets Bing (and Yahoo, DuckDuckGo, Yandex and others that use it) know right away when pages change.
// The key is public by design; the same text is served at /<key>.txt from public/.
const INDEXNOW_KEY = 'e7824e0b08d066e0a5485d25620b2968'
const xml = (v) => String(v).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c])
const pages = (library) => [
  '/',
  '/gallery/',
  '/about/',
  '/places/',
  '/contact/',
  '/book/',
  ...library.albums.map((a) => a.url),
]
const getSeed = () => ({ version: 'initial', library: catalog })
const photoIds = (s) => s?.library.albums.flatMap((a) => a.photos.map((p) => p.id)) || []
const removedIds = (s) => [
  ...(s.removed || []).map((r) => r.photo.id),
  ...(s.deletedAlbums || []).flatMap(({ album }) => album.photos.map((p) => p.id)),
]
const mime = { 'index.html': 'text/html', 'editor.js': 'text/javascript', 'editor.css': 'text/css' }
const linkPreview = {
  element(el) {
    const href = el.getAttribute('href')
    if (href && isPage(href.split('#')[0])) el.setAttribute('href', preview + href.slice(1))
  },
}

function checkSize(request, limit) {
  const size = Number(request.headers.get('content-length'))
  if (!size || size < 1 || size > limit) reject('Check the file size and try again.', 413)
}
async function body(request, limit = 32000) {
  checkSize(request, limit)
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    reject('Send the edit from Studio.')
  const data = await request.json().catch(() => null)
  if (!data || typeof data !== 'object') reject('Check your changes and try again.')
  return data
}

export class Portfolio extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.access = new Access(this.sql, env)
    this.bookings = new Bookings(this.sql)
    this.geocoder = new Geocoder(this.sql, env)
    this.visits = new Visits(this.sql)
    this.human = new HumanCheck(this.sql)
    this.mailer = new Mailer(env)
    this.sql.exec('CREATE TABLE IF NOT EXISTS snapshots (name TEXT PRIMARY KEY, content TEXT NOT NULL)')
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS photos (id TEXT, width INTEGER, bytes BLOB NOT NULL, PRIMARY KEY(id,width))',
    )
    this.rendered = new Map()
  }
  read(name) {
    const row = this.sql.exec('SELECT content FROM snapshots WHERE name=?', name).toArray()[0]
    return row ? JSON.parse(row.content) : null
  }
  write(name, value) {
    const json = JSON.stringify(value)
    if (new TextEncoder().encode(json).length > 6500000)
      reject('This collection has reached the Studio storage limit. No changes made.')
    this.sql.exec('INSERT OR REPLACE INTO snapshots (name,content) VALUES (?,?)', name, json)
  }
  current() {
    return this.read('draft') || this.read('live') || structuredClone(getSeed())
  }
  // Release only uploaded copies that no longer belong to a retained version.
  // Run in the same transaction as the corresponding snapshot change.
  releasePhotos(candidates, retained) {
    const keep = new Set(retained.flatMap(photoIds))
    for (const id of candidates) {
      if (!keep.has(id)) this.sql.exec('DELETE FROM photos WHERE id=?', id)
    }
  }
  state(active) {
    const draft = this.read('draft')
    const current = draft || this.read('live') || getSeed()
    return {
      ...current,
      active,
      draft: !!draft,
      canRestore: !!this.sql.exec("SELECT 1 FROM snapshots WHERE name='previous'").toArray().length,
      bookingRequests: (this.bookings.expire(), this.sql.exec("SELECT COUNT(*) AS n FROM bookings WHERE status='pending'").one().n),
    }
  }
  version(id) {
    const current = this.current()
    if (id !== current.version)
      reject('Changes were saved in another tab. Reload Studio before continuing.', 409)
    return current
  }
  async manage(request, url) {
    const action = url.pathname.slice(api.length)
    if (request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin || request.headers.get('X-Studio') !== '1')
        reject('Open Studio from the portfolio website.', 403)
    } else if (request.method !== 'GET' || !['library', 'bookings', 'visitors', 'backup', 'photo'].includes(action)) return missing()
    if (action === 'login') {
      const sessionCookie = await this.access.login(request, url, await body(request, 1024))
      return json(this.state(), 200, { 'Set-Cookie': sessionCookie })
    }
    const session = await this.access.session(request, url)
    if (action === 'logout')
      return json({ signedIn: false }, 200, { 'Set-Cookie': this.access.logout(url, session) })
    if (!session) reject('Sign in to edit the portfolio.', 401)
    if (action === 'library') return json(this.state())
    // Bookings are separate from the photo draft and take effect immediately.
    if (action === 'bookings')
      return json({ ...this.bookings.overview(), mail: this.mailer.ready, calendar: this.calendarLink() })
    if (action === 'visitors') return json(this.visits.overview(url.searchParams.get('days')))
    // Backup: everything Studio stores, so a copy can be kept off Cloudflare. Studio downloads the
    // list first, then each photo web copy, and packs them into one .zip on the photographer's computer.
    if (action === 'backup') {
      const photos = new Map()
      for (const row of this.sql.exec('SELECT id, width FROM photos ORDER BY id, width'))
        photos.set(row.id, [...(photos.get(row.id) || []), Number(row.width)])
      return json({
        format: 'pmsenthil-photography-backup',
        version: 1,
        created: new Date().toISOString(),
        site: prod,
        snapshots: { live: this.read('live'), draft: this.read('draft'), previous: this.read('previous') },
        bookings: this.bookings.export(),
        photos: [...photos].map(([id, widths]) => ({ id, widths })),
      })
    }
    if (action === 'photo') {
      const id = url.searchParams.get('id') || ''
      const width = Number(url.searchParams.get('width'))
      const row = this.sql.exec('SELECT bytes FROM photos WHERE id=? AND width=?', id, width).toArray()[0]
      if (!row) return missing()
      return new Response(row.bytes, {
        headers: { ...privateHeaders, 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' },
      })
    }
    if (action === 'booking') {
      const change = await body(request)
      // A new private calendar link; the old one stops working.
      if (change?.kind === 'calendar-reset')
        return json({ ...this.bookings.overview(), mail: this.mailer.ready, calendar: this.calendarLink(true) })
      let overview = this.bookings.change(change)
      // Accepting, declining or cancelling emails the customer straight away.
      const kind =
        change?.kind === 'decide' && { accept: 'confirmed', decline: 'declined', cancel: 'cancelled' }[change.decision]
      if (kind && this.mailer.ready && overview.settings.emails) {
        await this.bookingMail(kind, change.id)
        overview = this.bookings.overview()
      }
      return json({ ...overview, mail: this.mailer.ready, calendar: this.calendarLink() })
    }
    let data, upload, ref
    if (action === 'upload') {
      checkSize(request, 13000000)
      const form = await request.formData()
      try {
        data = JSON.parse(String(form.get('fields')))
      } catch {
        reject('Check the photograph and try again.')
      }
      if (data?.action !== 'upload') reject('Invalid upload.')
      // A batch is sent one image per request. If the connection was lost after
      // committing a file, its exact retry can recover the draft without a duplicate.
      if (data.uploadRef !== undefined) {
        ref = data.uploadRef
        if (typeof ref !== 'string' || !/^[a-f0-9-]{36}$/.test(ref)) reject('Invalid photo reference.')
        const receipt = this.read('last-upload')
        if (
          receipt?.ref === ref &&
          receipt.key === data.key &&
          receipt.from === data.version &&
          receipt.to === this.current().version
        )
          return json(this.state(data.key))
      }
      upload = await parseUpload(form)
    } else data = await body(request)
    const snapshot = this.version(data.version)
    if (action === 'save' || action === 'upload') {
      const active = applyChange(snapshot, data, upload?.photo)
      snapshot.version = crypto.randomUUID()
      this.ctx.storage.transactionSync(() => {
        if (upload)
          for (const file of upload.filesBySize)
            this.sql.exec(
              'INSERT INTO photos(id,width,bytes) VALUES (?,?,?)',
              upload.photo.id,
              file.width,
              file.bytes,
            )
        this.write('draft', snapshot)
        if (ref)
          this.write('last-upload', { ref, key: active, from: data.version, to: snapshot.version })
      })
      if (ref) return json({ version: snapshot.version, added: upload.photo })
      return json(this.state(active))
    }
    if (action === 'discard') {
      const live = this.read('live') || getSeed()
      this.ctx.storage.transactionSync(() => {
        this.releasePhotos(
          [...photoIds(snapshot), ...removedIds(snapshot)],
          [live, this.read('previous')],
        )
        this.sql.exec("DELETE FROM snapshots WHERE name='draft'")
      })
      return json(this.state())
    }
    if (action === 'restore') {
      const previous = this.read('previous')
      if (!previous || this.read('draft'))
        reject('Finish your current edits before restoring an earlier version.')
      this.write('draft', { ...previous, version: crypto.randomUUID() })
      return json(this.state())
    }
    if (action === 'publish') {
      if (!this.read('draft')) reject('There is no draft to publish.')
      const live = this.read('live') || getSeed()
      const visible = validatePublication(snapshot.library, live.library)
      // Check every affected URL before atomically making this version public.
      for (const path of pages(visible)) {
        const html = await renderPage(path, visible)
        if (!html.includes('<main') || !html.includes('</html>'))
          reject('Preview could not be completed. Your site is unchanged.')
      }
      this.version(snapshot.version)
      if (!(await this.access.session(request, url))) reject('Sign in again to publish.', 401)
      this.ctx.storage.transactionSync(() => {
        this.version(snapshot.version)
        this.releasePhotos(
          [...photoIds(this.read('previous')), ...removedIds(snapshot)],
          [live, snapshot],
        )
        this.write('previous', live)
        this.write('live', {
          library: snapshot.library,
          version: crypto.randomUUID(),
          publishedAt: new Date().toISOString(),
        })
        this.sql.exec("DELETE FROM snapshots WHERE name='draft'")
      })
      this.rendered.clear()
      if (url.origin === prod)
        this.ctx.waitUntil(
          fetch('https://api.indexnow.org/indexnow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({
              host: url.hostname,
              key: INDEXNOW_KEY,
              keyLocation: prod + '/' + INDEXNOW_KEY + '.txt',
              urlList: [...pages(visible), '/sitemap.xml'].map((p) => prod + p),
            }),
          }).catch(() => {}),
        )
      return json(this.state())
    }
    return missing()
  }
  // The list of pages and photographs for search engines, always matching what is published.
  sitemap(url) {
    const live = this.read('live') || getSeed()
    const library = visibleLibrary(live.library)
    const lastmod = (live.publishedAt || '').slice(0, 10)
    const origin = url.origin === prod || isLocal(url) ? url.origin : prod
    const entries = pages(library).map((path) => {
      const album = library.albums.find((a) => a.url === path)
      const photos = album ? album.photos : path === '/' ? library.albums.map((a) => a.photos[0]).filter(Boolean) : []
      return (
        '<url><loc>' + xml(origin + path) + '</loc>' + (lastmod ? '<lastmod>' + lastmod + '</lastmod>' : '') +
        photos
          .map((p) => '<image:image><image:loc>' + xml(new URL(p.src, origin).href) + '</image:loc></image:image>')
          .join('') +
        '</url>'
      )
    })
    const body =
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
      entries.join('\n') + '\n</urlset>\n'
    return new Response(body, {
      headers: { ...safe, 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    })
  }
  // The private calendar link's secret code (made once; a reset makes a new one).
  calendarCode(reset = false) {
    const get = () => this.sql.exec("SELECT value FROM site_secrets WHERE name='calendar-feed'").toArray()[0]?.value
    if (reset || !get()) {
      const code = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
      this.sql.exec("INSERT OR REPLACE INTO site_secrets (name, value) VALUES ('calendar-feed', ?)", code)
    }
    return get()
  }
  calendarLink(reset = false) {
    return prod + '/calendar/' + this.calendarCode(reset) + '.ics'
  }
  // The calendar file for Google Calendar and other apps, only for the right secret link.
  calendar(url) {
    const match = /^\/calendar\/([0-9a-f]{32})\.ics$/.exec(url.pathname)
    const code = this.sql.exec("SELECT value FROM site_secrets WHERE name='calendar-feed'").toArray()[0]?.value
    if (!match || !code) return missing()
    let diff = 0
    for (let i = 0; i < 32; i++) diff |= match[1].charCodeAt(i) ^ code.charCodeAt(i)
    if (diff) return missing()
    this.bookings.expire()
    return new Response(calendarFile(this.bookings.calendarRows()), {
      headers: {
        ...privateHeaders,
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="pm-senthil-photography.ics"',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    })
  }
  // Sends one automatic booking email and records only whether it went out.
  async bookingMail(kind, id) {
    const b = this.bookings.get(id)
    if (!b) return
    const profile = (this.read('live') || getSeed()).library.profile || {}
    const owner = profile.email
    const words = { owner: profile.name || 'PM Senthil' }
    if (kind === 'declined') words.otherDates = this.bookings.otherDates(b)
    const ok = await this.mailer.send({ to: b.email, replyTo: owner, message: bookingMessage(kind, b, words) })
    this.bookings.markMail(id, kind, ok)
    if (kind === 'received' && owner)
      await this.mailer.send({ to: owner, replyTo: b.email, message: bookingMessage('owner', b, words) })
  }
  // Public booking calendar and request form.
  async book(request, url) {
    const action = url.pathname.slice(bookApi.length)
    // A fresh ticket for the invisible person check (see humancheck.mjs).
    if (request.method === 'GET' && action === 'ticket')
      return new Response(JSON.stringify(await this.human.issue()), {
        headers: { ...safe, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    if (request.method === 'GET' && action === 'availability')
      return json(this.bookings.availability(url.searchParams.get('month') || ''))
    if (request.method === 'POST' && action === 'request') {
      if (request.headers.get('Origin') !== url.origin) reject('Please book from the website.', 403)
      if (!request.headers.get('content-type')?.startsWith('application/json'))
        reject('Please book from the website.')
      checkSize(request, 8000)
      const data = await request.json().catch(() => null)
      if (!data || typeof data !== 'object') reject('Please check the form and try again.')
      // Bots are turned away: known robot programs, and anything without a valid person-check ticket.
      if (BOT.test(request.headers.get('User-Agent') || 'bot')) reject('Please book from the website.', 403)
      let used
      try {
        used = await this.human.verify(data.ticket, data.nonce)
      } catch (err) {
        reject(err.message, err.status || 400)
      }
      const ip = request.headers.get('CF-Connecting-IP') || 'local'
      const booking = this.bookings.request(data, ip)
      used()
      // Tell the customer we have it, and tell the photographer, without slowing the page.
      if (this.mailer.ready && this.bookings.settings().emails)
        this.ctx.waitUntil(this.bookingMail('received', booking.id).catch(() => {}))
      return json({ ok: true, booking })
    }
    return missing()
  }
  async media(request, url) {
    const match = /^\/media\/([0-9a-f-]{36})\/(\d{1,4})\.jpg$/.exec(url.pathname)
    if (!match) return missing()
    const [, id, width] = match
    const live = this.read('live')
    const visible = live?.library.albums.some(
      (a) => !a.hidden && a.photos.some((p) => p.id === id && !p.hidden),
    )
    if (!visible && !(await this.access.session(request, url))) return missing()
    const row = this.sql
      .exec('SELECT bytes FROM photos WHERE id=? AND width=?', id, Number(width))
      .toArray()[0]
    if (!row) return missing()
    const headers = { ...(visible ? safe : privateHeaders), 'Content-Type': 'image/jpeg' }
    if (visible) {
      headers['Cache-Control'] = 'public, max-age=0, must-revalidate'
      headers.ETag = '"' + id + '-' + width + '"'
      if (request.headers.get('If-None-Match') === headers.ETag)
        return new Response(null, { status: 304, headers })
    }
    return new Response(request.method === 'HEAD' ? null : row.bytes, { headers })
  }
  async page(request, url, draft) {
    if (draft && !(await this.access.session(request, url)))
      return Response.redirect(url.origin + '/studio/', 303)
    const path = draft ? url.pathname.slice(preview.length - 1) : url.pathname
    if (!isPage(path)) return missing()
    const snapshot = draft ? this.current() : this.read('live')
    // Until the first publication the original static build remains authoritative.
    if (!snapshot) return new Response(null, { status: 204 })
    let library = visibleLibrary(snapshot.library)
    if (!pages(library).includes(path)) return missing()
    // Covers rotate daily, so a page rendered yesterday is not reused today.
    let key = snapshot.version + ':' + today() + ':' + path
    if (path === '/places/') {
      // Town positions for the map; any not known yet are looked up after this visit.
      const { known, missing: unknown } = this.geocoder.positions(library.albums.flatMap((a) => a.photos))
      library = { ...library, coords: known }
      key += ':' + Object.keys(known).length
      if (unknown.length) this.ctx.waitUntil(this.geocoder.lookup(unknown))
    }
    const html = this.rendered.get(key) || (await renderPage(path, library))
    if (!draft && html.length < 2000000) {
      if (this.rendered.size >= 16) this.rendered.delete(this.rendered.keys().next().value)
      this.rendered.set(key, html)
    }
    const headers = {
      ...(draft ? privateHeaders : { ...safe, 'Cache-Control': 'public, max-age=0, must-revalidate' }),
      'Content-Type': 'text/html; charset=utf-8',
    }
    const response = new Response(request.method === 'HEAD' ? null : html, { headers })
    if (!draft && this.visits.countable(request))
      // Count the visit after answering, never slowing or breaking the page; your own visits while signed in to Studio are left out.
      this.ctx.waitUntil(
        (async () => {
          if (await this.access.session(request, url)) return
          await this.visits.record(request, path)
        })().catch(() => {}),
      )
    if (!draft || request.method === 'HEAD') return response
    return new HTMLRewriter().on('a[href]', linkPreview).transform(response)
  }
  async fetch(request) {
    const url = new URL(request.url)
    try {
      if (url.pathname.startsWith(api)) return await this.manage(request, url)
      if (url.pathname.startsWith(bookApi)) return await this.book(request, url)
      if (url.pathname.startsWith('/media/')) return await this.media(request, url)
      if (url.pathname === '/sitemap.xml') return this.sitemap(url)
      if (url.pathname.startsWith('/calendar/')) return this.calendar(url)
      return await this.page(request, url, url.pathname.startsWith(preview))
    } catch (error) {
      if (error?.reportable) return json({ error: error.message }, error.status)
      console.error('Studio request failed', error.name)
      return json({ error: 'Could not complete the update. Reload Studio and check your draft.' }, 500)
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url),
      path = url.pathname
    const studio = path === '/studio' || path.startsWith('/studio/')
    const read = ['GET', 'HEAD'].includes(request.method)
    const media = path.startsWith('/media/')
    const booking = path.startsWith(bookApi)
    if (!read && !path.startsWith(api) && !booking) return missing()
    if (studio) {
      if (url.origin === 'http://pmsenthilphotography.com' && read)
        return Response.redirect(prod + path, 308)
      if (url.origin !== prod && !(isLocal(url) && env.STUDIO_TEST_SHA256)) return missing()
      if (path === '/studio') return Response.redirect(url.origin + '/studio/', 308)
      const file = path.slice(8) || 'index.html'
      if (Object.hasOwn(mime, file))
        return new Response(request.method === 'HEAD' ? null : editor[file], {
          headers: {
            ...privateHeaders,
            'Content-Type': mime[file] + '; charset=utf-8',
          },
        })
      if (!path.startsWith(api) && !path.startsWith(preview)) return missing()
    }
    if (path === '/sitemap.xml' || path.startsWith('/calendar/')) {
      try {
        return await env.PORTFOLIO.getByName('exhibition').fetch(request)
      } catch {
        return env.ASSETS.fetch(request)
      }
    }
    if (!studio && !media && !booking && !isPage(path)) {
      if (path !== '/' && !path.endsWith('/') && isPage(path + '/')) {
        url.pathname += '/'
        return Response.redirect(url.href, 308)
      }
      return env.ASSETS.fetch(request)
    }
    if (!studio && !media && !booking) {
      // Visitor country for Studio's statistics (Cloudflare knows it; nothing else is passed on).
      const headers = new Headers(request.headers)
      headers.delete('X-PM-Country')
      if (request.cf?.country) headers.set('X-PM-Country', String(request.cf.country))
      request = new Request(request, { headers })
    }
    try {
      const result = await env.PORTFOLIO.getByName('exhibition').fetch(request)
      if (!studio && !media && !booking && (result.status === 204 || result.status >= 500))
        return env.ASSETS.fetch(request)
      return result
    } catch {
      if (!studio && !media && !booking) return env.ASSETS.fetch(request)
      return json(
        {
          error: booking
            ? 'Booking is temporarily unavailable. Please try again soon or email instead.'
            : 'Studio is temporarily unavailable. Please try again.',
        },
        503,
      )
    }
  },
}
