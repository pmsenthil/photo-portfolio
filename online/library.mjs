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
export function validatePublication(library) {
  const publicData = visibleLibrary(library)
  if (!publicData.albums.length) reject('Keep at least one collection visible.')
  const empty = publicData.albums.find((a) => !a.photos.length)
  if (empty) reject('Add a visible photograph to “' + empty.title + '” or hide the empty album first.')
  return publicData
}
export function applyChange(library, data, image) {
  const album = library.albums.find((a) => a.key === data.key)
  if (data.action === 'profile') {
    const email = field(data.email, 240, true)
    if (!/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email)) reject('Enter a valid contact email.')
    Object.assign(library.profile, {
      email,
      bio: field(data.bio, 2200, true),
      tagline: field(data.tagline, 140, true),
    })
    return
  }
  if (data.action === 'create') {
    const title = field(data.title, 90, true),
      key = slug(title)
    if (!key || ['index', '404'].includes(key) || library.albums.some((a) => a.key === key))
      reject('Choose a unique album name with letters or numbers.')
    library.albums.push({
      key,
      title,
      folder: key,
      url: '/gallery/' + key + '/',
      order: library.albums.length + 1,
      description: field(data.description, 800),
      photos: [],
    })
    return key
  }
  if (!album) reject('Choose a collection first.')
  if (data.action === 'album') {
    album.title = field(data.title, 90, true)
    album.description = field(data.description, 800)
    album.hidden = data.hidden === true
  } else if (data.action === 'picture' || data.action === 'upload') {
    let photo
    if (data.action === 'upload') {
      if (!image) reject('Choose a photograph first.')
      photo = image
      album.photos.push(photo)
    } else {
      photo = album.photos.find((p) => p.id === data.id)
      if (!photo) reject('Choose a photograph again.')
    }
    Object.assign(photo, caption(data), { hidden: data.hidden === true })
    if (data.cover === true && !photo.hidden) {
      album.photos.splice(album.photos.indexOf(photo), 1)
      album.photos.unshift(photo)
    }
  } else reject('Unknown edit.')
  return album.key
}

// Check the encoding and actual dimensions of each new, canvas-produced JPEG.
// Refuse camera metadata, comments, non-JPEG data and out-of-range dimensions.
function dimensions(buffer) {
  const bytes = new DataView(buffer)
  const int = (offset) => bytes.getUint16(offset)
  const fail = () => reject('Use a single photograph that your browser can display.')
  if (bytes.byteLength < 64 || int(0) !== 0xffd8 || int(bytes.byteLength - 2) !== 0xffd9) fail()
  let result
  for (let at = 2; at + 4 < bytes.byteLength; ) {
    const marker = int(at),
      n = int(at + 2)
    if (n < 2 || at + 2 + n > bytes.byteLength || marker < 0xff00) fail()
    if (marker === 0xffe1 || marker === 0xffed || marker === 0xfffe) fail()
    if (marker === 0xffc0 || marker === 0xffc2) {
      if (n < 8 || result) fail()
      const width = int(at + 7),
        height = int(at + 5)
      if (!width || !height || Math.max(width, height) > 3000) fail()
      result = { width, height }
    }
    if (marker === 0xffda && result) return result
    at += n + 2
  }
  fail()
}

export async function parseUpload(form) {
  const files = form.getAll('print')
  if (!files.length || files.length > 5) reject('Select one photograph.')
  const id = crypto.randomUUID(),
    filesBySize = []
  for (const file of files) {
    if (file?.type !== 'image/jpeg' || file.size > 6_000_000) reject('Try a smaller JPG file.')
    const bytes = await file.arrayBuffer()
    const { width, height } = dimensions(bytes)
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
