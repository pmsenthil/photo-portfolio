// This exercises an isolated local Worker only. Start it with empty temporary storage.
import assert from 'node:assert/strict'
import sharp from 'sharp'
const origin = 'http://127.0.0.1:4391'
let cookie = '',
  state
const api = '/studio/api/'
const req = (path, options = {}) => fetch(origin + path, { redirect: 'manual', ...options })
const get = (path, auth = false) => req(path, auth ? { headers: { cookie } } : {})
const post = async (action, data, status = 200, headers = {}) => {
  const form = data instanceof FormData
  const r = await req(api + action, {
    method: 'POST',
    headers: {
      origin,
      cookie,
      'X-Studio': '1',
      ...(!form ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: form ? data : JSON.stringify(data),
  })
  const json = await r.json()
  assert.equal(r.status, status, action + ' ' + (json.error || 'unexpected response'))
  if (r.headers.get('set-cookie')) {
    assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
    cookie = r.headers.get('set-cookie').split(';')[0]
  }
  if (r.ok && json.version) state = json
  return json
}
const save = (data, status) => post('save', { version: state.version, ...data }, status)
const published = async (path = '/') => (await get(path)).text()
const preview = async (path = '/') => (await get('/studio/preview' + path, true)).text()
assert.equal((await get(api + 'library')).status, 401)
assert.equal((await get('/studio/preview/')).status, 303)
await post('login', { key: 'wrong' }, 401)
await post('login', { key: 'local-test-key' }, 403, { origin: 'https://example.org' })
await post('login', { key: 'local-test-key', remember: true })
assert.equal(state.version, 'initial')
const before = await published()
assert.equal(state.library.albums.length, 4)
assert.equal((await get('/studio/')).status, 200)
const bookmark = await req('/studio', { headers: { 'Sec-Fetch-Mode': 'navigate' } })
assert.equal(bookmark.status, 308)
assert.equal(bookmark.headers.get('location'), origin + '/studio/')
assert.equal((await get('/studio/server.mjs')).status, 404)
assert.equal((await get('/_studio/')).status, 404)
assert.equal((await get('/online/verifier.json')).status, 404)
console.log('Sign-in, session, private routes and origin checks passed.')
await save({ action: 'create', title: 'Photo journal', description: 'New collection' })
assert.equal(state.draft, true)
assert.equal(state.active, 'photo-journal')
await save({ action: 'album', key: state.active, title: 'Journal', version: 'initial' }, 409)
await post('publish', { version: state.version }, 400)
const fields = {
  action: 'upload',
  version: state.version,
  key: 'photo-journal',
  title: 'Dusk',
  alt: 'A jay',
  caption: 'West',
  place: 'Flagstaff',
  region: 'Arizona',
}
const form = new FormData()
form.set('fields', JSON.stringify(fields))
form.append('print', new Blob(['This is not a photo'], { type: 'image/jpeg' }), 'test.jpg')
await post('upload', form, 400)
form.delete('print')
for (const width of [480, 1150, 2500]) {
  const bytes = await sharp('src/assets/photos/Birds/01_Arizona_BlueJay.jpg')
    .resize({ width })
    .jpeg({ quality: 90 })
    .toBuffer()
  form.append('print', new Blob([bytes], { type: 'image/jpeg' }), 'copy.jpg')
}
await post('upload', form)
const added = state.library.albums.at(-1).photos[0]
assert.equal(added.title, 'Dusk')
assert.equal((await get(added.full)).status, 404)
const priv = await get(added.full, true)
assert.equal(priv.status, 200)
assert.match(priv.headers.get('cache-control'), /no-store/)
assert.equal((await get('/gallery/photo-journal/')).status, 404)
assert.equal(await published(), before)
assert.match(await preview(), /\/studio\/preview\/gallery\/photo-journal\//)
assert.match(await preview('/gallery/photo-journal/'), /Dusk/)
console.log('Private photo uploads, revisions, previews and draft isolation passed.')
// The web editor prepares one set of web copies per original, in selection order.
// Replay a lost response, skip an unreadable file, and choose the last photo as cover.
const batchFields = {
  ...fields,
  title: 'Pines',
  version: state.version,
  uploadRef: crypto.randomUUID(),
}
form.set('fields', JSON.stringify(batchFields))
const first = await post('upload', form)
assert.equal(first.added.title, 'Pines')
assert.ok(!first.library && first.version !== batchFields.version)
const replay = await post('upload', form)
assert.equal(replay.version, first.version)
assert.equal(replay.library.albums.at(-1).photos.length, 2)
const bad = new FormData()
bad.set(
  'fields',
  JSON.stringify({ ...batchFields, uploadRef: crypto.randomUUID(), version: first.version }),
)
bad.append('print', new Blob(['broken'], { type: 'image/jpeg' }), 'print.jpg')
await post('upload', bad, 400)
const lastFields = { ...batchFields, uploadRef: crypto.randomUUID(), title: 'Sunrise', cover: true, stamped: true }
form.set('fields', JSON.stringify(lastFields))
await post('upload', form, 409)
form.set('fields', JSON.stringify({ ...lastFields, version: first.version }))
const last = await post('upload', form)
state = await (await get(api + 'library', true)).json()
assert.equal(state.version, last.version)
assert.deepEqual(
  state.library.albums.at(-1).photos.map((p) => p.title),
  ['Sunrise', 'Dusk', 'Pines'],
)
// Studio built the logo into Sunrise, so only the others get the website overlay.
assert.deepEqual(
  state.library.albums.at(-1).photos.map((p) => p.stamped === true),
  [true, false, false],
)
const stampedPage = await preview('/gallery/photo-journal/')
assert.equal((stampedPage.match(/<img[^>]*alt="A jay"[^>]*>/g) || []).filter((t) => !/data-wm/.test(t)).length > 0, true)
assert.match(stampedPage, /<img[^>]*data-wm/)
assert.match(stampedPage, /(&quot;|")stamped(&quot;|"):true/)
assert.equal((await get(last.added.full)).status, 404)
assert.match(await preview('/gallery/photo-journal/'), /Sunrise/)
assert.equal(await published(), before)
console.log('Multiple uploads, safe retry, per-file errors, album cover and order passed.')
await save({
  action: 'picture',
  key: 'photo-journal',
  id: added.id,
  title: 'Jay_test',
  caption: '<script>draft</script>',
  cover: true,
  region: 'Arizona',
})
await save(
  { action: 'profile', email: 'example@example.com', bio: 'Test only.', tagline: 'Testing', instagram: 'javascript:alert(1)' },
  400,
)
await save({
  action: 'profile',
  email: 'example@example.com',
  bio: 'Test only.',
  tagline: 'Testing',
  facebook: 'facebook.com/test.page',
  instagram: '@test_photos',
  youtube: '@test_channel',
  sms: '(860) 555-0123',
  whatsapp: '+91 98765 43210',
})
assert.equal(state.library.profile.sms, '+18605550123')
assert.match(await preview('/contact/'), /href="sms:\+18605550123"[^>]*aria-label="Text message"/)
assert.match(await preview('/contact/'), /href="https:\/\/wa\.me\/919876543210"[^>]*aria-label="WhatsApp"/)
await save({ action: 'profile', email: 'example@example.com', bio: 'Test only.', tagline: 'Testing', sms: 'call me' }, 400)
assert.equal(state.library.profile.instagram, 'https://www.instagram.com/test_photos/')
assert.match(await preview('/about/'), /Test only\./)
assert.match(await preview('/contact/'), /href="https:\/\/www\.facebook\.com\/test\.page"[^>]*aria-label="Facebook"/)
assert.match(await preview('/'), /href="https:\/\/www\.instagram\.com\/test_photos\/"/)
assert.match(await preview('/'), /href="https:\/\/www\.youtube\.com\/@test_channel"[^>]*aria-label="YouTube"/)
assert.doesNotMatch(await published('/contact/'), /aria-label="Instagram"/)
assert.doesNotMatch(await published('/about/'), /Test only\./)
await post('publish', { version: state.version })
assert.ok(!state.draft && state.canRestore)
assert.match(await published(), /Jay_test/)
assert.doesNotMatch(await published(), /<script>draft<\/script>/)
assert.match(await published('/gallery/photo-journal/'), /Jay_test/)
assert.match(await published('/gallery/photo-journal/'), /Sunrise/)
assert.match(await published('/gallery/photo-journal/'), /Pines/)
assert.match(await published('/places/'), /Jay_test/)
assert.match(await published('/about/'), /Test only\./)
assert.match(await published('/contact/'), /aria-label="Instagram"/)
assert.equal((await get('/gallery/photo-journal')).status, 308)
for (const [, url] of added.srcset.matchAll(/(\/media\/[^ ]+)/g)) {
  const image = await get(url)
  assert.equal(image.status, 200)
  const meta = await sharp(await image.arrayBuffer()).metadata()
  assert.ok(!meta.exif && meta.format === 'jpeg')
}
console.log('Publication, text escaping, live photos, galleries, profile and map passed.')
await save({ action: 'album', key: 'photo-journal', title: 'Unlisted', hidden: true })
assert.doesNotMatch(await preview(), /Jay_test/)
await post('discard', { version: state.version })
assert.match(await preview(), /Jay_test/)
await post('restore', { version: state.version })
assert.doesNotMatch(await preview(), /Jay_test/)
assert.match(await published(), /Jay_test/)
await post('publish', { version: state.version })
assert.doesNotMatch(await published(), /Jay_test/)
assert.equal((await get(added.full)).status, 404)
// The previous publication still owns its uploads. Bring it back, then test
// a cover change and a removal through the same versioned draft API as Studio.
await post('restore', { version: state.version })
await post('publish', { version: state.version })
const journal = 'photo-journal'
const order = () => state.library.albums.find((a) => a.key === journal).photos.map((p) => p.title)
const originalOrder = order()
const beforeMove = state.version
const move = { action: 'move', key: journal, id: first.added.id, position: 0 }
const remove = { action: 'remove', key: journal, id: added.id }
await save({ ...move, position: 3 }, 400)
await save({ ...move, position: -1 }, 400)
await save({ ...remove, key: 'birds' }, 400)
await save(move)
assert.deepEqual(order(), ['Pines', 'Jay_test', 'Sunrise'])
await save({ ...remove, version: beforeMove }, 409)
await save(remove)
await save(remove, 400)
state = await (await get(api + 'library', true)).json()
assert.deepEqual(order(), ['Pines', 'Sunrise'])
assert.equal(state.removed[0].photo.title, 'Jay_test')
assert.doesNotMatch(await preview('/gallery/photo-journal/'), /Jay_test/)
assert.match(await published('/gallery/photo-journal/'), /Jay_test/)
assert.equal((await get(added.full)).status, 200)
await save({ ...remove, action: 'reinstate' })
assert.deepEqual(order(), ['Pines', 'Jay_test', 'Sunrise'])
assert.equal(state.removed, undefined)
await post('discard', { version: state.version })
assert.deepEqual(order(), originalOrder)
await save(move)
await save(remove)
const birds = state.library.albums.find((a) => a.key === 'birds')
await save({ action: 'remove', key: birds.key, id: birds.photos[0].id })
await post('publish', { version: state.version })
assert.equal(state.removed, undefined)
assert.match(await published('/gallery/birds/'), /No photos yet/)
const liveAlbum = await published('/gallery/photo-journal/')
assert.ok(liveAlbum.includes('Pines') && liveAlbum.indexOf('Pines') < liveAlbum.indexOf('Sunrise'))
assert.doesNotMatch(liveAlbum, /Jay_test/)
assert.match(await published(), /Pines/)
assert.equal((await get(added.full)).status, 404)
await post('restore', { version: state.version })
assert.deepEqual(order(), originalOrder)
assert.equal((await get(added.full, true)).status, 200)
await post('publish', { version: state.version })
assert.equal((await get(added.full)).status, 200)
// A never-published upload can be restored until the draft is discarded.
form.set('fields', JSON.stringify({ ...fields, version: state.version }))
await post('upload', form)
const draftOnly = state.library.albums.at(-1).photos.at(-1)
await save({ ...remove, id: draftOnly.id })
assert.equal((await get(draftOnly.full, true)).status, 200)
await post('discard', { version: state.version })
assert.equal((await get(draftOnly.full, true)).status, 404)
assert.equal((await get(added.full)).status, 200)
console.log('Move, remove, undo, empty collection links, publication and rollback passed.')
// Reorder a published album, then verify all the places that link to it.
const albumKeys = () => state.library.albums.map((a) => a.key)
const originalKeys = albumKeys()
const moveAlbum = { action: 'moveAlbum', key: journal, position: 0 }
const deleteAlbum = { action: 'deleteAlbum', key: journal }
const restoreAlbum = { action: 'restoreAlbum', key: journal }
const previousVersion = state.version
await save({ ...moveAlbum, position: originalKeys.length }, 400)
await save(moveAlbum)
await save({ ...deleteAlbum, version: previousVersion }, 409)
const newOrder = [journal, ...originalKeys.filter((key) => key !== journal)]
assert.deepEqual(albumKeys(), newOrder)
assert.deepEqual(order(), originalOrder)
const firstLink = (html) => html.match(/href="(?:\/studio\/preview)?\/gallery\/([a-z0-9-]+)\/"/)?.[1]
assert.equal(firstLink(await published('/gallery/')), originalKeys[0])
assert.equal(firstLink(await preview('/gallery/')), journal)
await post('publish', { version: state.version })
assert.equal(firstLink(await published('/gallery/')), journal)
assert.equal(firstLink(await published()), journal)
const journalPage = await published('/gallery/photo-journal/')
assert.ok(journalPage.includes('href="/gallery/' + originalKeys[0] + '/"><span>Next collection</span>'))
await save(deleteAlbum)
await save(deleteAlbum, 400)
await save({ action: 'create', title: 'Photo Journal' }, 400)
state = await (await get(api + 'library', true)).json()
assert.equal(state.deletedAlbums[0].album.key, journal)
assert.equal((await get('/studio/preview/gallery/photo-journal/', true)).status, 404)
assert.equal((await get('/gallery/photo-journal/')).status, 200)
assert.equal((await get(added.full)).status, 200)
await save(restoreAlbum)
assert.deepEqual(albumKeys(), newOrder)
assert.deepEqual(order(), originalOrder)
assert.equal(state.deletedAlbums, undefined)
await save(deleteAlbum)
await post('publish', { version: state.version })
assert.equal(state.deletedAlbums, undefined)
assert.doesNotMatch(await published('/gallery/'), /photo-journal/)
assert.equal((await get('/gallery/photo-journal/')).status, 404)
assert.equal((await get(added.full)).status, 404)
await post('restore', { version: state.version })
assert.equal((await get(added.full, true)).status, 200)
await post('publish', { version: state.version })
assert.deepEqual(albumKeys(), newOrder)
assert.deepEqual(order(), originalOrder)
assert.equal((await get(added.full)).status, 200)
// Copies uploaded only to a deleted draft album can be freed on discard.
await save({ action: 'create', title: 'Outtakes' })
form.set('fields', JSON.stringify({ ...fields, key: 'outtakes', version: state.version }))
await post('upload', form)
const outtake = state.library.albums.at(-1).photos[0].full
await save({ action: 'deleteAlbum', key: 'outtakes' })
assert.equal((await get(outtake, true)).status, 200)
await post('discard', { version: state.version })
assert.equal((await get(outtake, true)).status, 404)
assert.equal((await get(added.full)).status, 200)
console.log('Album order, homepage, navigation, deletion, restore and media retention passed.')

// Booking: public calendar and request, then Studio review. Times are Connecticut time.
assert.equal((await get('/book/')).status, 200)
assert.match(await published('/book/'), /Based in Connecticut/)
assert.match(await published('/contact/'), /href="\/book\/"/)
const ctToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const nextMonth = new Date(Date.parse(ctToday.slice(0, 7) + '-15T12:00:00Z') + 31 * 86400000).toISOString().slice(0, 7)
const open = await (await get('/book/api/availability?month=' + nextMonth)).json()
assert.ok(open.types.includes('Wedding'))
const [day, slots] = Object.entries(open.days)[0]
const [start, most] = slots[0]
// The invisible person check: a signed ticket plus a small puzzle, not usable in the first 3 seconds.
const solve = async () => {
  const { ticket, bits } = await (await get('/book/api/ticket')).json()
  const { leadingZeroBits } = await import('./humancheck.mjs')
  let nonce = 0
  while ((await leadingZeroBits(ticket + ':' + nonce)) < bits) nonce++
  return { ticket, nonce }
}
const early = await solve()
const proofs = []
const bookPost = (data, headers = {}, proof = proofs.shift()) =>
  req('/book/api/request', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ ...data, ...proof }),
  })
const asking = { name: 'Test Customer', email: 'test@example.com', phone: '860 555 0123', type: 'Wedding', notes: 'Test only', guests: '80', heard: 'Instagram', contact: 'call', date: day, start, hours: Math.min(2, most) }
assert.equal((await bookPost(asking, {}, early)).status, 400) // sent faster than a person could
proofs.push(await solve(), await solve(), await solve())
await new Promise((r) => setTimeout(r, 3200))
assert.equal((await bookPost(asking, {}, {})).status, 400) // no person-check ticket
assert.equal((await bookPost(asking, {}, { ticket: early.ticket, nonce: 0 })).status, 400) // puzzle not solved
assert.equal((await bookPost(asking, { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' }, early)).status, 403) // known robot
assert.equal((await bookPost(asking, { origin: 'https://example.org' }, early)).status, 403)
assert.equal((await req('/book/api/request', { method: 'PUT' })).status, 404)
const used = proofs[0]
const sent = await bookPost(asking)
assert.equal(sent.status, 200, (await sent.clone().json()).error)
assert.equal((await bookPost({ ...asking, date: Object.keys(open.days)[1] }, {}, used)).status, 400) // a ticket works once
assert.match((await sent.clone().json()).booking.ref, /^PM-[0-9A-F]{6}$/)
assert.equal((await bookPost(asking)).status, 409) // same time can't be taken twice
const after = await (await get('/book/api/availability?month=' + nextMonth)).json()
assert.ok(!(after.days[day] || []).some(([t]) => t === start))
const listed = await (await get(api + 'bookings', true)).json()
assert.equal(listed.pending, 1)
assert.equal((await get(api + 'bookings')).status, 401) // customers' details need sign-in
const id = listed.bookings[0].id
const accepted = await post('booking', { kind: 'decide', id, decision: 'accept' })
assert.equal(accepted.bookings[0].status, 'confirmed')
assert.equal(accepted.pending, 0)
assert.equal(accepted.bookings[0].guests, 80)
assert.equal(accepted.bookings[0].contact, 'call')
await post('booking', { kind: 'event', date: day, title: 'Busy', allDay: true })
const rangeEnd = Object.keys(after.days).at(-1)
await post('booking', { kind: 'event', date: day, until: rangeEnd, title: 'Away' })
assert.deepEqual(Object.keys((await (await get('/book/api/availability?month=' + nextMonth)).json()).days).filter((d) => d >= day && d <= rangeEnd), [])
assert.ok(!(await (await get('/book/api/availability?month=' + nextMonth)).json()).days[day])
await post('booking', { kind: 'settings', settings: { ...listed.settings, open: false } })
assert.deepEqual((await (await get('/book/api/availability?month=' + nextMonth)).json()).days, {})
// Booking changes never touch the photo draft.
assert.equal((await get(api + 'library', true).then((r) => r.json())).draft, false)
console.log('Booking calendar, request, review and settings passed.')
const prior = cookie
await post('logout', {})
cookie = prior
assert.equal((await get(api + 'library', true)).status, 401)
console.log('Hide, discard, restore, republish and sign out passed.')
