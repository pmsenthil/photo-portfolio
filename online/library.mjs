import { coverOf } from '../src/lib/rotation.mjs'
// The only client-editable values are text, visibility, and order. All site URLs,
// identifiers and image attributes are created on the server.
export function reject(message, status = 400) {
  throw Object.assign(new Error(message), { status, reportable: true })
}
export function field(value, max, required = false) {
  const v = typeof value === 'string' ? value.trim() : ''
  if ((required && !v) || v.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))
    reject('Please check the required fields and text lengths.')
  return v
}
const caption = (data) => {
  const title = field(data.title, 100, true)
  return {
    title,
    alt: field(data.alt, 600) || title,
    caption: field(data.caption, 600),
    camera: field(data.camera, 160),
    place: field(data.place, 70),
    region: field(data.region, 70),
  }
}
// Social links accept a full link, a link without https://, or a bare username.
// Only https links on the network's own domain are stored, so a profile can
// never point visitors to another site or run script from a link.
const networks = {
  facebook: { label: 'Facebook', hosts: ['facebook.com', 'fb.com'], home: 'https://www.facebook.com/' },
  instagram: { label: 'Instagram', hosts: ['instagram.com'], home: 'https://www.instagram.com/' },
  youtube: { label: 'YouTube', hosts: ['youtube.com'], home: 'https://www.youtube.com/@' },
}
// Phone numbers for the Text message and WhatsApp logos. Accepts spaces, dashes, dots and
// brackets; a 10-digit number is treated as a US number. Stored as +<digits> only.
export function phoneNumber(value, label) {
  const v = field(value, 40)
  if (!v) return ''
  if (!/^\+?[\d\s().-]+$/.test(v)) reject('Check the ' + label + '. Use digits only, for example 860 555 0123.')
  let digits = v.replace(/\D/g, '')
  if (!v.startsWith('+')) {
    if (digits.length === 10) digits = '1' + digits
    else if (!(digits.length === 11 && digits.startsWith('1')))
      reject('Check the ' + label + '. For a number outside the US, start with + and the country code.')
  }
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0'))
    reject('Check the ' + label + '. It looks too short or too long.')
  return '+' + digits
}
const phones = { sms: 'text message number', whatsapp: 'WhatsApp number' }

export function socialLink(network, value) {
  const { label, hosts, home } = networks[network]
  let v = field(value, 200)
  if (!v) return ''
  const problem = () =>
    reject('Check the ' + label + ' link. Paste the page address or just the username.')
  if (/^@?[a-z0-9._-]{1,80}$/i.test(v)) {
    if (/^@?[.]|[.]$/.test(v)) problem()
    v = home + v.replace(/^@/, '') + (network === 'instagram' ? '/' : '')
  } else if (!/^https?:\/\//i.test(v)) v = 'https://' + v
  let url
  try {
    url = new URL(v)
  } catch {
    problem()
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|web)\./, '')
  if (!hosts.includes(host) || url.username || url.password || url.port || url.pathname.length < 2)
    problem()
  url.protocol = 'https:'
  url.hostname = network === 'facebook' && host === 'fb.com' ? 'www.facebook.com' : 'www.' + host
  url.hash = ''
  // Instagram and YouTube share links add tracking codes. Facebook needs ?id= for some pages.
  if (network !== 'facebook') url.search = ''
  return url.href
}
const slug = (value) =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export function visibleLibrary(library) {
  return {
    profile: library.profile,
    albums: library.albums
      .filter((a) => !a.hidden)
      .map((a) => ({
        ...a,
        photos: a.photos.filter((p) => !p.hidden),
      })),
  }
}
export function validatePublication(library, published) {
  const publicData = visibleLibrary(library)
  if (!publicData.albums.length) reject('Keep at least one collection visible.')
  // Existing collections have a public URL and an empty-gallery view. Removing
  // the last photo keeps that link working. New albums still need a first photo.
  if (!publicData.albums.some((a) => a.photos.length)) reject('Keep at least one photograph visible.')
  const empty = publicData.albums.find(
    (a) => !a.photos.length && !published?.albums.some((old) => old.key === a.key && !old.hidden),
  )
  if (empty) reject('Add a visible photograph to “' + empty.title + '” or hide the empty album first.')
  return publicData
}
function moveTo(items, from, to) {
  if (!Number.isInteger(to) || to < 0 || to >= items.length) reject('Choose a valid position.')
  const [item] = items.splice(from, 1)
  items.splice(to, 0, item)
}

// Count gaps in the draft so items can be restored in any order. Photos in
// different albums have independent positions. Album positions use one list.
function removalPosition(from, removed, key) {
  for (const item of removed) {
    if (item.key === key && item.position <= from) from++
  }
  return from
}

function organizeAlbums(snapshot, data) {
  const { albums } = snapshot.library
  const from = albums.findIndex((a) => a.key === data.key)
  let selected = data.key
  if (data.action === 'restoreAlbum') {
    const deleted = snapshot.deletedAlbums || []
    const index = deleted.findIndex(({ album }) => album.key === data.key)
    if (index === -1 || from !== -1) reject('Choose a deleted album to restore.')
    const [item] = deleted.splice(index, 1)
    albums.splice(item.position - index, 0, item.album)
    if (!deleted.length) delete snapshot.deletedAlbums
  } else {
    if (from === -1) reject('Choose an album first.')
    if (data.action === 'moveAlbum') {
      moveTo(albums, from, data.position)
    } else {
      if (albums.length === 1) reject('Create another album before deleting your last one.')
      const deleted = (snapshot.deletedAlbums ??= [])
      const [album] = albums.splice(from, 1)
      deleted.push({ album, position: removalPosition(from, deleted) })
      deleted.sort((a, b) => a.position - b.position)
      selected = albums[Math.min(from, albums.length - 1)].key
    }
  }
  albums.forEach((a, index) => (a.order = index + 1))
  return selected
}

export function applyChange(snapshot, data, image) {
  const { library } = snapshot
  if (['moveAlbum', 'deleteAlbum', 'restoreAlbum'].includes(data.action))
    return organizeAlbums(snapshot, data)
  const album = library.albums.find((a) => a.key === data.key)
  if (data.action === 'profile') {
    const email = field(data.email, 240, true)
    if (!/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email)) reject('Enter a valid contact email.')
    Object.assign(library.profile, {
      email,
      bio: field(data.bio, 2200, true),
      tagline: field(data.tagline, 140, true),
    })
    for (const network of Object.keys(networks)) {
      const link = socialLink(network, data[network])
      if (link) library.profile[network] = link
      else delete library.profile[network]
    }
    for (const [key, label] of Object.entries(phones)) {
      const number = phoneNumber(data[key], label)
      if (number) library.profile[key] = number
      else delete library.profile[key]
    }
    return
  }
  if (data.action === 'create') {
    const title = field(data.title, 90, true),
      key = slug(title)
    if (!key || ['index', '404'].includes(key) || library.albums.some((a) => a.key === key))
      reject('Choose a unique album name with letters or numbers.')
    if (snapshot.deletedAlbums?.some(({ album }) => album.key === key))
      reject('This album is in Deleted albums. Restore it or choose a different name.')
    library.albums.push({
      key,
      title,
      folder: key,
      url: '/gallery/' + key + '/',
      order: library.albums.length + 1,
      description: field(data.description, 800),
      photos: [],
      // A new album starts its daily cover rotation with its first photo, from today.
      coverDay: connecticutToday(),
    })
    return key
  }
  if (!album) reject('Choose a collection first.')
  if (data.action === 'remove' || data.action === 'move') {
    const from = album.photos.findIndex((p) => p.id === data.id)
    if (from === -1) reject('Choose a photograph in this album.')
    if (data.action === 'move') {
      moveTo(album.photos, from, data.position)
    } else {
      const removed = (snapshot.removed ??= [])
      const position = removalPosition(from, removed, album.key)
      const [photo] = album.photos.splice(from, 1)
      removed.push({ key: album.key, position, photo })
      removed.sort((a, b) => a.position - b.position)
    }
  } else if (data.action === 'reinstate') {
    const removed = snapshot.removed || []
    const index = removed.findIndex((r) => r.key === album.key && r.photo.id === data.id)
    if (index === -1) reject('Choose a removed photo from this album.')
    const [item] = removed.splice(index, 1)
    const earlier = removed.slice(0, index).filter((r) => r.key === album.key).length
    album.photos.splice(item.position - earlier, 0, item.photo)
    if (!removed.length) delete snapshot.removed
  } else if (data.action === 'album') {
    album.title = field(data.title, 90, true)
    album.description = field(data.description, 800)
    album.hidden = data.hidden === true
  } else if (data.action === 'picture' || data.action === 'upload') {
    let photo
    if (data.action === 'upload') {
      if (!image) reject('Choose a photograph first.')
      photo = image
      // Studio built the logo watermark into this photo's web copies.
      if (data.stamped === true) photo.stamped = true
      // The first photo in an empty album is its cover that day; the rotation starts from it.
      if (!album.photos.length) album.coverDay = connecticutToday()
      album.photos.push(photo)
    } else {
      photo = album.photos.find((p) => p.id === data.id)
      if (!photo) reject('Choose a photograph again.')
    }
    // Today's cover before this edit (the daily rotation through the visible photos).
    const visibleBefore = album.photos.filter((p) => !p.hidden)
    const coverBefore = data.action === 'upload' ? null : coverOf({ photos: visibleBefore, coverDay: album.coverDay })
    Object.assign(photo, caption(data), { hidden: data.hidden === true })
    if (data.cover === true && !photo.hidden && (data.action === 'upload' || photo !== coverBefore)) {
      // The chosen cover moves to the front (unless it already leads) and shows from today;
      // the daily rotation continues from it.
      if (data.action === 'upload' || visibleBefore[0] !== photo) {
        album.photos.splice(album.photos.indexOf(photo), 1)
        album.photos.unshift(photo)
      }
      album.coverDay = connecticutToday()
    } else if (data.cover === false && data.action !== 'upload' && photo === coverBefore && !photo.hidden) {
      // "Not the cover": today's cover becomes the next photo, keeping the album's order.
      const visible = album.photos.filter((p) => !p.hidden)
      if (visible.length > 1) album.coverDay = daysBefore(connecticutToday(), visible.indexOf(photo) + 1)
    }
  } else reject('Unknown edit.')
  return album.key
}

function daysBefore(day, n) {
  return new Date(Date.parse(day + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10)
}

function connecticutToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function invalidJpeg() {
  reject('Studio could not read the web copy. Try exporting the photo as a JPG and uploading it again.')
}

// Escaped FF bytes and restart markers belong to the compressed pixels. Other
// markers end a scan, including when another scan follows in a progressive JPEG.
function scanEnd(bytes, start) {
  let at = start
  while ((at = bytes.indexOf(0xff, at)) !== -1) {
    const next = bytes[at + 1]
    if (next === 0 || (next >= 0xd0 && next <= 0xd7)) at += 2
    else if (at > start) return at
    else invalidJpeg()
  }
  invalidJpeg()
}

// Safari adds EXIF and Photoshop records even to a blank canvas. Strip APP1
// (EXIF/XMP), APP13 (IPTC) and comments from every web copy before storage.
// Keep the compressed pixels and color profile intact, without a second encode.
function cleanJpeg(buffer) {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const int = (offset) => view.getUint16(offset)
  const end = bytes.length - 2
  if (bytes.length < 64 || int(0) !== 0xffd8 || int(end) !== 0xffd9) invalidJpeg()
  let width,
    height,
    scanned = false
  let kept = 2
  for (let at = 2; at < end; ) {
    if (bytes[at] !== 0xff) invalidJpeg()
    if (bytes[at + 1] === 0xff) {
      at++ // marker padding
      continue
    }
    if (at + 4 > end) invalidJpeg()
    const marker = int(at),
      n = int(at + 2)
    let next = at + 2 + n
    if (n < 2 || next > end) invalidJpeg()
    if (marker === 0xffc0 || marker === 0xffc2) {
      if (width || n < 11 || n !== 8 + 3 * bytes[at + 9]) invalidJpeg()
      width = int(at + 7)
      height = int(at + 5)
      if (!width || !height || Math.max(width, height) > 3000) invalidJpeg()
    } else if (marker === 0xffda) {
      if (!width || n < 8 || n !== 6 + 2 * bytes[at + 4]) invalidJpeg()
      next = scanEnd(bytes, next)
      scanned = true
    } else if (marker === 0xffe1 || marker === 0xffed || marker === 0xfffe) {
      at = next
      continue
    } else if (!(marker >= 0xffe0 && marker <= 0xffef) && ![0xffc4, 0xffdb, 0xffdd].includes(marker)) {
      invalidJpeg()
    }
    if (kept !== at) bytes.copyWithin(kept, at, next)
    kept += next - at
    at = next
  }
  if (!scanned) invalidJpeg()
  if (kept === end) return { width, height, bytes: buffer }
  bytes.copyWithin(kept, end)
  return { width, height, bytes: buffer.slice(0, kept + 2) }
}

export async function parseUpload(form) {
  const files = form.getAll('print')
  if (!files.length || files.length > 5) reject('Select one photograph.')
  const id = crypto.randomUUID(),
    filesBySize = []
  for (const file of files) {
    if (file?.type !== 'image/jpeg' || file.size > 6_000_000) reject('Try a smaller JPG file.')
    const { width, height, bytes } = cleanJpeg(await file.arrayBuffer())
    filesBySize.push({ width, height, bytes, url: '/media/' + id + '/' + width + '.jpg' })
  }
  filesBySize.sort((a, b) => a.width - b.width)
  const { width, height, url } = filesBySize.at(-1)
  for (const [i, f] of filesBySize.entries()) {
    if (Math.abs(f.height - (f.width * height) / width) > 3 || filesBySize[i - 1]?.width === f.width)
      reject('The image sizes do not match. Select the photograph again.')
  }
  const pick = (n) => (filesBySize.find((f) => f.width >= n) || filesBySize.at(-1)).url
  const photo = {
    id,
    file: id + '.jpg',
    width,
    height,
    thumb: pick(400),
    src: pick(1050),
    large: pick(1600),
    full: url,
    srcset: filesBySize.map((f) => f.url + ' ' + f.width + 'w').join(', '),
    sourceTitle: '',
    blur: filesBySize[0].url,
  }
  return { photo, filesBySize }
}
