'use strict'
const byId = (id) => document.getElementById(id)
const editor = byId('dialog'),
  form = byId('edit'),
  signin = byId('signin'),
  photo = byId('photo'),
  single = byId('picture-fields'),
  batch = byId('batch-fields'),
  grid = byId('grid'),
  albumList = byId('albums'),
  arrange = byId('arrange'),
  organizer = byId('organize'),
  submit = byId('save')
let state,
  active,
  current,
  action,
  queue = [],
  batchSaved = 0,
  saving = false,
  objectURL,
  toastTimer
const busyText = 'Please wait…'
function note(message, duration = 6000) {
  byId('toast').textContent = message
  clearTimeout(toastTimer)
  if (message) toastTimer = setTimeout(() => note(''), duration)
}
function clearPreview() {
  if (objectURL) URL.revokeObjectURL(objectURL)
  objectURL = null
  byId('image').removeAttribute('src')
  byId('image').hidden = true
  photo.value = ''
  queue = []
  batchSaved = 0
  byId('batch-list').replaceChildren()
  batch.hidden = batch.disabled = true
  editor.classList.remove('batch')
  byId('progress').hidden = true
  byId('cancel').textContent = 'Cancel'
  submit.disabled = false
}
function lock(message = '') {
  cancelDrag()
  if (organizer.open) organizer.close()
  if (editor.open) editor.close()
  if (byId('bookings').open) byId('bookings').close()
  clearPreview()
  state = active = current = null
  form.reset()
  grid.replaceChildren()
  byId('removed-list').replaceChildren()
  albumList.replaceChildren()
  byId('deleted-list').replaceChildren()
  byId('deleted-albums').open = false
  showAlbumOrder(false)
  byId('mobile').replaceChildren()
  for (const id of ['album-title', 'description', 'summary']) byId(id).textContent = ''
  byId('workspace').hidden = true
  byId('entry').hidden = false
  byId('key').value = ''
  byId('key').type = 'password'
  byId('show').textContent = 'Show'
  byId('error').textContent = message
  note('')
}
async function request(path, data) {
  const options = { cache: 'no-store', credentials: 'same-origin' }
  if (data) {
    options.method = 'POST'
    options.headers = { 'X-Studio': '1' }
    if (data instanceof FormData) options.body = data
    else {
      options.headers['Content-Type'] = 'application/json'
      options.body = JSON.stringify(data)
    }
  }
  let response, result
  try {
    response = await fetch('/studio/api/' + path, options)
    result = await response.json()
  } catch {
    throw Error(
      path === 'upload' && queue.length
        ? 'Could not confirm this upload.'
        : 'Studio could not connect. Check your connection and reload to see the latest draft.',
    )
  }
  if (response.status === 401 && path !== 'login')
    lock(path === 'library' ? '' : 'Please sign in again to continue.')
  if (!response.ok)
    throw Object.assign(Error(result.error || 'Please try again.'), { status: response.status })
  return result
}
function element(tag, text, cls) {
  const el = document.createElement(tag)
  if (text) el.textContent = text
  if (cls) el.className = cls
  return el
}
function showAlbumOrder(open) {
  arrange.setAttribute('aria-expanded', String(open))
  arrange.textContent = open ? 'Done' : 'Arrange albums'
}
arrange.onclick = () => showAlbumOrder(arrange.getAttribute('aria-expanded') !== 'true')

function renderAlbums(albums) {
  const singleAlbum = albums.length < 2
  byId('album-tip').hidden = arrange.hidden = singleAlbum
  if (singleAlbum) showAlbumOrder(false)
  albumList.replaceChildren(
    ...albums.map((a, index) => {
      const row = byId('album-row').content.firstElementChild.cloneNode(true)
      const button = row.querySelector('.select-album')
      button.title = a.title
      button.querySelector('span').textContent = a.title
      button.querySelector('small').textContent = a.hidden ? 'Hidden' : String(a.photos.length)
      if (a === active) button.setAttribute('aria-current', 'true')
      button.onclick = () => {
        showAlbumOrder(false)
        render(state, a.key)
      }
      const handle = row.querySelector('.move')
      handle.hidden = singleAlbum
      if (!singleAlbum) {
        handle.title = 'Drag to reorder or click to choose a position'
        handle.setAttribute(
          'aria-label',
          'Move album ' + a.title + ', position ' + (index + 1) + ' of ' + albums.length,
        )
        handle.onclick = () => organize('moveAlbum', a)
        row.onpointerdown = (event) => startDrag(event, row, a, index, albumList)
      }
      return row
    }),
  )
  byId('mobile').replaceChildren(
    ...albums.map((a) => new Option(a.title + (a.hidden ? ' · Hidden' : ''), a.key)),
  )
  byId('mobile').value = active.key
  const deleted = state.deletedAlbums || []
  const panel = byId('deleted-albums')
  panel.hidden = !deleted.length
  if (!deleted.length) panel.open = false
  panel.querySelector('summary').textContent = 'Deleted albums (' + deleted.length + ')'
  byId('deleted-list').replaceChildren(
    ...deleted.map(({ album }) => {
      const row = element('div')
      const restore = element('button', 'Restore', 'text')
      restore.setAttribute('aria-label', 'Restore album ' + album.title)
      restore.onclick = () => saveArrangement('restoreAlbum', album)
      row.append(element('span', album.title), restore)
      return row
    }),
  )
}
function render(result, target) {
  cancelDrag()
  if ('bookingRequests' in result) bookingBadge(result.bookingRequests)
  const previous = target || result.active || active?.key
  if (active?.key !== previous) byId('removed').open = false
  state = result
  const { albums } = state.library
  active = albums.find((a) => a.key === previous) || albums[0]
  byId('entry').hidden = true
  byId('workspace').hidden = false
  byId('status').textContent = state.draft ? 'Unpublished changes' : 'Published'
  byId('status').classList.toggle('pending', state.draft)
  byId('hint').textContent = state.draft
    ? 'Only you can see the saved draft.'
    : 'Save a draft to preview changes before publishing.'
  byId('preview').hidden = byId('discard').hidden = !state.draft
  byId('preview').href = '/studio/preview/' + (active.hidden ? '' : active.url.slice(1))
  byId('publish').disabled = !state.draft
  byId('restore').hidden = !state.canRestore || state.draft
  renderAlbums(albums)
  byId('album-title').textContent = active.title
  byId('description').textContent = active.description
  const cover = active.photos.find((p) => !p.hidden)
  const count = active.photos.length
  byId('summary').textContent =
    (active.hidden ? 'Album hidden · ' : '') +
    (count > 1
      ? count +
        ' photos · ' +
        (matchMedia('(pointer: coarse)').matches
          ? 'Drag the Move handle or tap it to choose a position.'
          : 'Drag a photo or click Move to reorder.') +
        ' The first visible photo is the cover.'
      : count
        ? '1 photo · Select the photo to edit it.'
        : 'Choose Add photos to start this album.')
  const removed = (state.removed || []).filter((item) => item.key === active.key)
  byId('removed').hidden = !removed.length
  if (!removed.length) byId('removed').open = false
  byId('removed').querySelector('summary').textContent = 'Removed photos (' + removed.length + ')'
  byId('removed-list').replaceChildren(
    ...removed.map(({ photo }) => {
      const row = element('div')
      const img = element('img')
      img.alt = ''
      img.loading = 'lazy'
      img.src = photo.thumb
      const restore = element('button', 'Restore', 'text')
      restore.setAttribute('aria-label', 'Restore ' + photo.title)
      restore.onclick = () => saveArrangement('reinstate', photo)
      row.append(img, element('span', photo.title), restore)
      return row
    }),
  )
  // Keep loaded thumbnails when only the order or draft status changes.
  const existing = new Map(Array.from(grid.children, (tile) => [tile.dataset.photo, tile]))
  grid.replaceChildren(
    ...active.photos.map((p, i) => {
      const tile = existing.get(p.id) || byId('photo-tile').content.firstElementChild.cloneNode(true)
      tile.dataset.photo = p.id
      const image = tile.querySelector('img')
      if (image.getAttribute('src') !== p.thumb) image.src = p.thumb
      tile.querySelector('strong').textContent = p.title
      tile.querySelector('strong').title = p.title
      const flag = p.hidden ? 'Hidden' : p === cover ? 'Cover' : ''
      markPosition(tile, i, flag)
      const control = (selector, label, handler) => {
        const button = tile.querySelector(selector)
        button.setAttribute('aria-label', label + ' ' + p.title)
        button.onclick = handler
        return button
      }
      const edit = () => openForm('picture', p)
      control('.picture', 'Edit photo ' + (i + 1) + (flag ? ', ' + flag : '') + ',', edit)
      control('.edit-photo', 'Edit', edit)
      control('.remove-photo', 'Remove', () => organize('remove', p))
      const move = control('.move', 'Move', () => organize('move', p))
      move.hidden = count < 2
      tile.onpointerdown = null
      if (count > 1) {
        move.title = 'Drag to reorder or click to choose a position'
        tile.onpointerdown = (event) => startDrag(event, tile, p, i)
      }
      return tile
    }),
  )
}
function markPosition(tile, index, flag) {
  tile.querySelector('.number').textContent = String(index + 1).padStart(2, '0')
  tile.querySelector('.flag').textContent = flag
}
const forms = {
  upload: ['Add photos', 'picture'],
  picture: ['Edit photograph', 'picture'],
  create: ['New album', 'album'],
  album: ['Edit album', 'album'],
  profile: ['Edit profile', 'profile'],
  publish: [
    'Publish changes?',
    null,
    'All saved changes will be visible on pmsenthilphotography.com. This includes captions, location details and any edits to your profile.',
    'Publish to website',
  ],
  discard: [
    'Discard draft?',
    null,
    'This removes all unpublished changes and new photographs in this draft. The live portfolio stays as it is.',
    'Discard draft',
  ],
  restore: [
    'Restore previous version?',
    null,
    'The last version of your portfolio will open as a private draft. You can review it before publishing.',
    'Restore as draft',
  ],
}
function openForm(kind, record = {}) {
  if (saving) return
  note('')
  action = kind
  current = record
  form.reset()
  clearPreview()
  const [title, type, confirmation, button] = forms[kind]
  byId('edit-title').textContent = title
  byId('confirm').textContent = confirmation || ''
  if (kind === 'publish') {
    const deleted = state.deletedAlbums || []
    if (deleted.length)
      byId('confirm').textContent +=
        ' This will delete ' +
        deleted.map(({ album }) => '“' + album.title + '”').join(', ') +
        ' and all photos in ' +
        (deleted.length === 1 ? 'that album.' : 'those albums.')
    const removed = state.removed?.filter((p) => !deleted.some(({ album }) => album.key === p.key))
    if (removed?.length)
      byId('confirm').textContent +=
        ' This will also remove ' + countPhotos(removed.length) + ' from your albums.'
  }
  byId('remove-current').hidden = kind !== 'picture'
  byId('delete-album').hidden = kind !== 'album' || state.library.albums.length === 1
  byId('last-album').hidden = kind !== 'album' || state.library.albums.length > 1
  byId('feedback').textContent = ''
  byId('save').textContent = button || 'Save draft'
  form.querySelector('details').open = false
  for (const group of form.querySelectorAll('fieldset')) {
    group.disabled = group.hidden = group.id !== type + '-fields'
    if (group.disabled) continue
    for (const input of group.elements) {
      if (input.type === 'checkbox') {
        input.checked =
          input.name === 'cover'
            ? !!record.id && record.id === active.photos.find((p) => !p.hidden)?.id
            : !!record[input.name]
      } else if (input.type !== 'file') input.value = record[input.name] || ''
    }
  }
  byId('picker').hidden = kind !== 'upload'
  byId('hide-photo').hidden = kind === 'upload'
  if (kind === 'upload') single.hidden = single.disabled = true
  photo.required = kind === 'upload'
  if (record.src) {
    byId('image').src = record.src
    byId('image').hidden = false
  }
  editor.showModal()
  editor.scrollTop = 0
  if (kind === 'upload') photo.focus()
}
function problem(text) {
  byId('feedback').textContent = text
  byId('save').scrollIntoView({ block: 'nearest' })
}
function photoTitle(file) {
  return (
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/^\d+[-_ ]+/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 100) || 'Untitled'
  )
}
async function loadPhoto(file, image, url) {
  if (file.size > 80 * 1024 * 1024) throw Error('This file exceeds 80 MB. Choose a smaller copy.')
  image.src = url
  try {
    await image.decode()
  } catch {
    throw Error('This file could not be read. Try exporting it as a JPG.')
  }
}
async function withPhoto(file, use) {
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    await loadPhoto(file, image, url)
    return await use(image)
  } finally {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}
// The logo watermark is built into every new web copy, centered, at 15%
// strength. The original file on this device is never changed. If the logo
// can't load, the photo uploads without it and the website shows it as an
// overlay instead.
let studioLogo
function loadLogo() {
  studioLogo ??= new Promise((done) => {
    const logo = new Image()
    logo.onload = () => done(logo)
    logo.onerror = () => {
      studioLogo = null
      done(null)
    }
    logo.src = '/brand/watermark.png'
  })
  return studioLogo
}
async function webCopies(fields, img) {
  await img.decode()
  const w = img.naturalWidth,
    h = img.naturalHeight
  if (!w || !h) throw Error('Choose a readable photograph.')
  const logo = await loadLogo()
  const canvas = element('canvas')
  const body = new FormData()
  body.set('fields', JSON.stringify(logo ? { ...fields, stamped: true } : fields))
  const scale = Math.min(1, 3000 / Math.max(w, h))
  const full = Math.max(1, Math.floor(w * scale))
  const sizes = [480, 960, 1600].filter((n) => n < full * 0.93).concat(full)
  for (const width of sizes) {
    canvas.width = width
    canvas.height = Math.max(1, Math.min(3000, Math.round((width * h) / w)))
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw Error('Unable to resize this photograph. Try a smaller file.')
    ctx.fillStyle = '#101110'
    ctx.fillRect(0, 0, width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, width, canvas.height)
    if (logo) {
      const lw = width * 0.46,
        lh = (lw * logo.naturalHeight) / logo.naturalWidth
      ctx.globalAlpha = 0.15
      ctx.drawImage(logo, (width - lw) / 2, (canvas.height - lh) / 2, lw, lh)
      ctx.globalAlpha = 1
    }
    let copy
    for (const quality of [0.93, 0.88, 0.8]) {
      copy = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality))
      if (copy && copy.size < 6000000) break
    }
    if (!copy || copy.size >= 6000000) throw Error('Please export a smaller JPG and try again.')
    body.append('print', copy, 'print.jpg')
  }
  canvas.width = canvas.height = 1
  return body
}
// Keep a small thumbnail for each selection. Only decode one original at a time.
function batchRow(file) {
  const row = element('div', '', 'upload-row')
  const thumbnail = element('canvas')
  thumbnail.width = 256
  thumbnail.height = 192
  thumbnail.setAttribute('aria-hidden', 'true')
  const info = element('div')
  const title = element('input')
  title.type = 'text'
  title.value = photoTitle(file)
  title.required = true
  title.maxLength = 100
  title.setAttribute('aria-label', 'Title for ' + file.name)
  const controls = element('div', '', 'group')
  const label = element('label', '', 'check')
  const cover = element('input')
  cover.type = 'checkbox'
  cover.setAttribute('aria-label', 'Use ' + file.name + ' as cover')
  label.append(cover, 'Cover')
  const remove = element('button', 'Remove', 'text')
  remove.type = 'button'
  remove.setAttribute('aria-label', 'Remove ' + file.name)
  controls.append(label, remove)
  const issue = element('small', '', 'issue')
  info.append(title, controls, element('small', file.name), issue)
  row.append(thumbnail, info)
  const item = { file, row, title, cover, thumbnail, issue, ref: crypto.randomUUID() }
  cover.onchange = () => {
    if (cover.checked) for (const other of queue) if (other !== item) other.cover.checked = false
  }
  remove.onclick = () => {
    const i = queue.indexOf(item)
    queue.splice(i, 1)
    row.remove()
    if (!queue.length) {
      if (batchSaved) return editor.close()
      clearPreview()
      byId('picker').hidden = false
      photo.required = true
      byId('feedback').textContent = ''
      submit.textContent = 'Save draft'
      photo.focus()
      return
    }
    updateBatch()
    queue[Math.min(i, queue.length - 1)].title.focus({ preventScroll: true })
  }
  return item
}
function countPhotos(n) {
  return n + (n === 1 ? ' photo' : ' photos')
}
function updateBatch() {
  const count = countPhotos(queue.length)
  byId('batch-summary').textContent = count + ' for ' + active.title
  submit.textContent = queue.some((item) => item.failed)
    ? 'Retry ' + count
    : 'Save ' + count + ' to draft'
}
async function thumbnails(selected) {
  for (const item of [...selected]) {
    if (queue !== selected || saving) break
    if (!item.row.isConnected) continue
    try {
      await withPhoto(item.file, (img) => {
        const canvas = item.thumbnail
        const scale = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight)
        const w = img.naturalWidth * scale,
          h = img.naturalHeight * scale
        canvas.getContext('2d')?.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
      })
    } catch (err) {
      if (!saving) item.issue.textContent = err.message
    }
  }
}
photo.onchange = async () => {
  const files = Array.from(photo.files)
  if (objectURL) URL.revokeObjectURL(objectURL)
  objectURL = null
  byId('feedback').textContent = ''
  const preview = byId('image')
  preview.hidden = true
  preview.removeAttribute('src')
  single.disabled = single.hidden = files.length !== 1
  if (!files.length) return
  if (files.length > 1) {
    photo.required = false
    photo.value = ''
    byId('picker').hidden = true
    queue = files.map(batchRow)
    byId('batch-list').replaceChildren(...queue.map((item) => item.row))
    batch.disabled = batch.hidden = false
    editor.classList.add('batch')
    updateBatch()
    editor.scrollTop = 0
    return thumbnails(queue)
  }
  const file = files[0]
  const title = single.querySelector('[name=title]')
  title.value = photoTitle(file)
  submit.disabled = true
  objectURL = URL.createObjectURL(file)
  try {
    await loadPhoto(file, preview, objectURL)
    if (photo.files[0] === file) preview.hidden = false
  } catch (err) {
    if (photo.files[0] === file) {
      photo.value = ''
      single.disabled = single.hidden = true
      problem(err.message)
    }
  } finally {
    if (!photo.files.length || photo.files[0] === file) submit.disabled = false
  }
}

async function saveBatch() {
  const selected = queue
  const total = selected.length
  const progress = byId('progress')
  const cancel = byId('cancel')
  const albumKey = active.key
  let stopped = ''
  saving = true
  batch.disabled = submit.disabled = cancel.disabled = true
  progress.max = total
  progress.value = 0
  progress.hidden = false
  submit.textContent = 'Saving…'
  try {
    for (const [i, item] of selected.entries()) {
      byId('feedback').textContent = 'Saving ' + (i + 1) + ' of ' + total + ' · ' + item.file.name
      item.issue.textContent = ''
      const fields = {
        action: 'upload',
        key: albumKey,
        version: state.version,
        uploadRef: item.ref,
        title: item.title.value.trim() || photoTitle(item.file),
        cover: item.cover.checked,
      }
      let sent = false
      try {
        const data = await withPhoto(item.file, (img) => webCopies(fields, img))
        sent = true
        const result = await request('upload', data)
        // Use the latest revision for the next file. Only the new photo needs to travel back.
        if (result.library) state = result
        else {
          const album = state.library.albums.find((a) => a.key === albumKey)
          if (fields.cover) album.photos.unshift(result.added)
          else album.photos.push(result.added)
          state.version = result.version
          state.draft = true
        }
        item.saved = true
        item.row.remove()
        batchSaved++
      } catch (err) {
        if (!state || queue !== selected) return
        item.failed = true
        item.issue.textContent = err.message
        // A bad image is local to one row. Pause on a lost connection or a conflicting draft.
        if (sent && ![400, 413, 415, 422].includes(err.status)) {
          stopped = err.status === 409 ? err.message : 'Upload paused. Check your connection and retry.'
          break
        }
      }
      progress.value = i + 1
    }
    render(state, albumKey)
    queue = selected.filter((item) => !item.saved)
    if (!queue.length) {
      editor.close()
      note(countPhotos(batchSaved) + ' saved to your draft.')
    } else {
      if (batchSaved) cancel.textContent = 'Done'
      byId('feedback').textContent =
        (batchSaved ? countPhotos(batchSaved) + ' saved to your draft. ' : '') +
        (stopped || 'Retry or remove the remaining files.')
      updateBatch()
      editor.scrollTop = 0
    }
  } finally {
    saving = false
    cancel.disabled = submit.disabled = false
    batch.disabled = batch.hidden
    progress.hidden = true
  }
}

function organize(kind, item) {
  if (saving) return
  note('')
  const album = kind.endsWith('Album')
  const move = kind === 'move' || kind === 'moveAlbum'
  const items = album ? state.library.albums : active.photos
  const position = byId('position')
  position.disabled = byId('position-label').hidden = !move
  position.max = items.length
  position.value = items.indexOf(item) + 1
  byId('position-label').querySelector('span').textContent =
    (album ? 'Album position' : 'Position in album') + ' (1–' + position.max + ')'
  const preview = album ? item.photos.find((p) => !p.hidden) || item.photos[0] : item
  byId('organize-image').hidden = !preview
  if (preview) byId('organize-image').src = preview.thumb
  byId('organize-error').textContent = ''
  if (album) {
    byId('organize-title').textContent = move ? 'Move album' : 'Delete album?'
    byId('organize-name').textContent = item.title + ' · ' + countPhotos(item.photos.length)
    byId('organize-hint').textContent = move
      ? 'Visible albums appear in this order on the homepage and in the gallery.'
      : 'Publishing will remove this album’s page and all its photos from the portfolio. You can restore the album under Deleted albums until you publish.'
    byId('organize-save').textContent = move ? 'Move album' : 'Delete album'
  } else {
    byId('organize-title').textContent = move ? 'Move photo' : 'Remove photo?'
    byId('organize-name').textContent = item.title + ' · ' + active.title
    const last =
      !active.hidden && !item.hidden && !active.photos.some((other) => other !== item && !other.hidden)
    byId('organize-hint').textContent = move
      ? 'The first visible photo is the album cover.'
      : (last ? 'This leaves the album empty. ' : '') +
        'You can restore this photo under Removed photos until you publish.'
    byId('organize-save').textContent = move ? 'Move photo' : 'Remove from album'
  }
  byId('organize-form').onsubmit = (e) => {
    e.preventDefault()
    saveArrangement(kind, item, move ? position.valueAsNumber - 1 : undefined)
  }
  organizer.showModal()
  if (move) {
    position.focus()
    position.select()
  }
}
byId('remove-current').onclick = () => organize('remove', current)
byId('delete-album').onclick = () => organize('deleteAlbum', active)
byId('organize-cancel').onclick = () => organizer.close()
organizer.oncancel = (event) => {
  if (saving) event.preventDefault()
}
organizer.onclose = () => {
  byId('organize-form').onsubmit = null
  byId('organize-image').removeAttribute('src')
  byId('organize-name').textContent = ''
}

async function saveArrangement(kind, item, position) {
  if (saving || !state) return
  const album = kind.endsWith('Album')
  const source = (album ? state.library.albums : active.photos).indexOf(item)
  if (position !== undefined && source === position) {
    if (organizer.open) organizer.close()
    return
  }
  saving = true
  const workspace = byId('workspace')
  workspace.inert = true
  workspace.setAttribute('aria-busy', 'true')
  byId('organize-save').disabled = byId('organize-cancel').disabled = true
  byId('organize-error').textContent = ''
  let focus
  try {
    const result = await request('save', {
      action: kind,
      key: album ? item.key : active.key,
      version: state.version,
      id: item.id,
      position,
    })
    if (organizer.open) organizer.close()
    if (editor.open) editor.close()
    render(result, kind === 'moveAlbum' ? active.key : undefined)
    if (album) {
      byId('preview').href = '/studio/preview/gallery/'
      if (kind === 'moveAlbum') {
        focus = albumList.children[position].querySelector('.move')
        note('Draft saved · Album ' + (position + 1) + ' of ' + state.library.albums.length, 2800)
      } else {
        focus = albumList.offsetWidth ? albumList.querySelector('[aria-current]') : byId('mobile')
        note(
          kind === 'deleteAlbum' ? 'Album moved to Deleted albums.' : 'Album restored to draft.',
          3500,
        )
      }
      return
    }
    const index =
      kind === 'remove'
        ? Math.min(source, active.photos.length - 1)
        : active.photos.findIndex((p) => p.id === item.id)
    focus =
      grid.children[index]?.querySelector(kind === 'move' ? '.move' : '.picture') || byId('upload')
    note(
      kind === 'move'
        ? 'Draft saved · Position ' + (index + 1) + ' of ' + active.photos.length
        : kind === 'remove'
          ? 'Photo removed from draft.'
          : 'Photo restored to draft.',
      2800,
    )
  } catch (error) {
    if (!state) return
    if (organizer.open) byId('organize-error').textContent = error.message
    else {
      render(state, active.key)
      note(error.message)
    }
  } finally {
    saving = false
    workspace.inert = false
    workspace.removeAttribute('aria-busy')
    byId('organize-save').disabled = byId('organize-cancel').disabled = false
    focus?.focus({ preventScroll: true })
    focus?.scrollIntoView({ block: 'nearest' })
  }
}

// Mouse users can drag the image itself. On a touchscreen only the handle
// captures the gesture so the rest of the album still scrolls normally.
let drag
function startDrag(event, tile, item, index, list = grid) {
  if (drag || saving || !event.isPrimary || event.button !== 0) return
  const album = list === albumList
  const handle = event.target.closest('.move')
  if (!handle && (event.pointerType !== 'mouse' || !event.target.closest('.picture, .select-album')))
    return
  const { clientX: x, clientY: y, pointerId } = event
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  drag = { list, tile, pointerId, index, target: index, listeners, x, y }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== pointerId) return
      if (!drag.ghost) {
        if (Math.hypot(e.clientX - x, e.clientY - y) < 6) return
        note('')
        list.setPointerCapture(pointerId)
        const ghost = album
          ? element('div', item.title, 'drag-preview album-drag')
          : element('img', '', 'drag-preview')
        if (!album) {
          ghost.src = item.thumb
          ghost.alt = ''
        }
        ghost.setAttribute('aria-hidden', 'true')
        document.body.append(ghost)
        drag.ghost = ghost
        drag.tiles = Array.from(list.children)
        const rect = tile.getBoundingClientRect()
        const style = getComputedStyle(list)
        const gap = parseFloat(style.columnGap)
        drag.dx = rect.width + gap
        drag.dy = rect.height + parseFloat(style.rowGap)
        drag.columns = Math.max(1, Math.round((list.clientWidth + gap) / drag.dx))
        drag.offsetX = gap / 2
        drag.offsetY = parseFloat(style.rowGap) / 2
        list.classList.add('dragging')
        tile.classList.add('lifted')
        drag.frame = requestAnimationFrame(scrollDrag)
      }
      drag.x = e.clientX
      drag.y = e.clientY
      placeDrag()
    },
    options,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== pointerId) return
      if (!drag.ghost) return cancelDrag()
      drag.x = e.clientX
      drag.y = e.clientY
      placeDrag()
      const { target, outside, tiles } = drag
      cancelDrag(!outside && target !== index)
      if (outside || target === index) return
      list.insertBefore(tile, target < index ? tiles[target] : tiles[target].nextSibling)
      saveArrangement(album ? 'moveAlbum' : 'move', item, target)
    },
    options,
  )
  const lost = (e) => {
    if (e.pointerId === pointerId) cancelDrag()
  }
  window.addEventListener('pointercancel', lost, options)
  list.addEventListener(
    'lostpointercapture',
    (e) => {
      if (e.target === list) lost(e)
    },
    options,
  )
  window.addEventListener('blur', () => cancelDrag(), options)
  const initialWidth = innerWidth
  window.addEventListener(
    'resize',
    () => {
      if (innerWidth !== initialWidth) cancelDrag()
    },
    options,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') cancelDrag()
    },
    options,
  )
}
function placeDrag() {
  const { list, ghost, tiles, x, y, dx, dy, columns, index } = drag
  const bounds = list.getBoundingClientRect()
  drag.outside =
    x < bounds.left - 12 || x > bounds.right + 12 || y < bounds.top - 12 || y > bounds.bottom + 12
  ghost.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%, -50%)'
  ghost.classList.toggle('outside', drag.outside)
  const col = Math.max(0, Math.min(columns - 1, Math.floor((x - bounds.left + drag.offsetX) / dx)))
  const row = Math.max(0, Math.floor((y - bounds.top + drag.offsetY) / dy))
  const target = drag.outside ? index : Math.min(tiles.length - 1, row * columns + col)
  if (drag.target === target) return
  // Preview the new slots without changing the focus order or saving on every move.
  drag.target = target
  const preview = list === grid ? active.photos.slice() : null
  if (preview) preview.splice(target, 0, preview.splice(index, 1)[0])
  const cover = preview?.find((p) => !p.hidden)
  tiles.forEach((item, i) => {
    const to =
      i === index ? target : i > index && i <= target ? i - 1 : i < index && i >= target ? i + 1 : i
    const left = ((to % columns) - (i % columns)) * dx
    const top = (Math.floor(to / columns) - Math.floor(i / columns)) * dy
    const transform = i === to ? '' : 'translate(' + left + 'px,' + top + 'px)'
    if (!transform && !item.style.transform) return
    item.style.transform = transform
    if (preview)
      markPosition(item, to, preview[to].hidden ? 'Hidden' : preview[to] === cover ? 'Cover' : '')
  })
}
function scrollDrag() {
  const edge = 72
  const speed = Math.max(0, drag.y - innerHeight + edge) - Math.max(0, edge - drag.y)
  if (speed) {
    // Stop at the first or last row so the drop target stays under the pointer.
    const rect = drag.list.getBoundingClientRect()
    const room = speed < 0 ? -rect.top : rect.bottom - innerHeight
    const step = Math.min(18, Math.ceil(Math.abs(speed) / 4), Math.floor(room))
    if (step > 0 && drag.x >= rect.left && drag.x <= rect.right) {
      window.scrollBy(0, Math.sign(speed) * step)
      placeDrag()
    }
  }
  drag.frame = requestAnimationFrame(scrollDrag)
}
function cancelDrag(dropped = false) {
  if (!drag) return
  const { list, listeners, frame, tile, tiles, ghost, pointerId } = drag
  listeners.abort()
  drag = null
  if (!ghost) return
  cancelAnimationFrame(frame)
  ghost.remove()
  list.classList.remove('dragging')
  tile.classList.remove('lifted')
  const cover = active.photos.find((p) => !p.hidden)
  tiles.forEach((item, i) => {
    item.style.transform = ''
    if (list === grid && !dropped) {
      const p = active.photos[i]
      markPosition(item, i, p.hidden ? 'Hidden' : p === cover ? 'Cover' : '')
    }
  })
  if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId)
  // Safari can send a click on the original button after a drag.
  const block = (e) => e.stopImmediatePropagation()
  list.addEventListener('click', block, true)
  setTimeout(() => list.removeEventListener('click', block, true), 0)
}

byId('mobile').onchange = (e) => render(state, e.target.value)
for (const name of Object.keys(forms))
  if (byId(name))
    byId(name).onclick = () =>
      openForm(name, name === 'profile' ? state.library.profile : name === 'album' ? active : {})
byId('cancel').onclick = () => editor.close()
editor.oncancel = (e) => {
  if (saving) e.preventDefault()
}
editor.onclose = () => {
  clearPreview()
  form.reset()
}
form.onsubmit = async (event) => {
  event.preventDefault()
  if (saving || !state) return
  if (queue.length) return saveBatch()
  saving = true
  photo.disabled = true
  const fields = {
    ...Object.fromEntries(new FormData(form)),
    action,
    version: state.version,
    key: active.key,
    id: current.id,
  }
  for (const prop of ['cover', 'hidden']) fields[prop] = fields[prop] === 'on'
  for (const b of form.querySelectorAll('button')) b.disabled = true
  const kind = action
  submit.textContent = busyText
  byId('feedback').textContent = ''
  try {
    const route = kind === 'upload' ? kind : forms[kind][1] ? 'save' : kind
    if (kind === 'upload') problem('Preparing web copies on this device…')
    const payload = kind === 'upload' ? await webCopies(fields, byId('image')) : fields
    problem(
      route === 'upload'
        ? 'Uploading photograph…'
        : route === 'publish'
          ? 'Checking every page before publishing…'
          : 'Saving…',
    )
    const result = await request(route, payload)
    render(result)
    if (kind === 'profile') byId('preview').href = '/studio/preview/about/'
    editor.close()
    note(
      {
        publish: 'Published. Your website is up to date.',
        discard: 'Draft discarded.',
        restore: 'Previous version restored as a draft.',
      }[kind] || 'Draft saved. Preview it or keep editing.',
    )
  } catch (err) {
    if (editor.open) problem(err.message)
  } finally {
    saving = false
    photo.disabled = false
    submit.textContent = forms[kind][3] || 'Save draft'
    for (const b of form.querySelectorAll('button')) b.disabled = false
  }
}
byId('show').onclick = () => {
  const input = byId('key')
  input.type = input.type === 'password' ? 'text' : 'password'
  byId('show').textContent = input.type === 'text' ? 'Hide' : 'Show'
}
signin.onsubmit = async (event) => {
  event.preventDefault()
  byId('enter').disabled = true
  byId('error').textContent = ''
  try {
    const result = await request('login', {
      key: byId('key').value.trim(),
      remember: byId('remember').checked,
    })
    byId('key').value = ''
    render(result)
  } catch (err) {
    byId('error').textContent = err.message
  } finally {
    byId('enter').disabled = false
  }
}
byId('logout').onclick = async () => {
  try {
    await request('logout', {})
    lock()
    signin.reset()
  } catch (err) {
    note('Could not sign out. Check your connection and try again.')
  }
}
async function resume() {
  byId('enter').disabled = true
  try {
    render(await request('library'))
  } catch (error) {
    if (error.message !== 'Sign in to edit the portfolio.') lock(error.message)
  } finally {
    byId('enter').disabled = false
  }
}
window.addEventListener('pageshow', (event) => {
  if (event.persisted) resume()
})
resume()

// ---------------------------------------------------------------------------
// Bookings: customer requests, the photographer's own events and weekly hours.
// These save straight to the live website (no draft), separately from photos.
const dialogBookings = byId('bookings')
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
let bookingData = null
const clock = (m) => {
  const h = Math.floor(m / 60) % 24
  return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (h < 12 ? ' AM' : ' PM')
}
const toInput = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
const fromInput = (v) => {
  const [h, m] = String(v).split(':').map(Number)
  return h * 60 + m
}
const longDate = (d) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
function bookingBadge(count) {
  const badge = byId('booking-badge')
  badge.hidden = !count
  badge.textContent = count || ''
  badge.setAttribute('aria-label', count + ' new booking request' + (count === 1 ? '' : 's'))
}
function showTab(name) {
  for (const t of ['requests', 'events', 'hours']) {
    byId('tab-' + t).setAttribute('aria-selected', String(t === name))
    byId('panel-' + t).hidden = t !== name
  }
}
for (const t of ['requests', 'events', 'hours']) byId('tab-' + t).onclick = () => showTab(t)
async function changeBooking(change, button) {
  if (button) button.disabled = true
  try {
    renderBookings(await request('booking', change))
    return true
  } catch (err) {
    if (err.status === 409 && change.kind === 'decide' && change.decision === 'accept') {
      if (confirm(err.message + '\n\nAccept anyway?')) return changeBooking({ ...change, force: true }, button)
    } else note(err.message)
    return false
  } finally {
    if (button) button.disabled = false
  }
}
function confirmationEmail(b) {
  const when = longDate(b.date) + ', ' + clock(b.start) + ' – ' + clock(b.start + b.minutes)
  const subject = 'Your ' + b.type.toLowerCase() + ' booking is confirmed'
  const text =
    'Hi ' + b.name.split(' ')[0] + ',\n\nThank you for booking with PM Senthil Photography. ' +
    'Your ' + b.type.toLowerCase() + ' session is confirmed for ' + when + (b.place ? ' at ' + b.place : '') +
    '.\n\nI look forward to working with you.\n\nPM Senthil'
  return 'mailto:' + b.email + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text)
}
function bookingCard(b) {
  const card = element('article', '', 'booking-card ' + b.status)
  const head = element('div', '', 'booking-when')
  head.append(
    element('strong', longDate(b.date)),
    element('span', clock(b.start) + ' – ' + clock(b.start + b.minutes) + ' · ' + b.hours + (b.hours === 1 ? ' hour' : ' hours')),
    element('span', { pending: 'New request', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled' }[b.status], 'pill'),
  )
  const who = element('div', '', 'booking-who')
  const mail = element('a', b.email)
  mail.href = 'mailto:' + b.email
  const tel = element('a', b.phone)
  tel.href = 'tel:' + b.phone.replace(/[^\d+]/g, '')
  who.append(element('p', b.type + ' · ' + b.name, 'booking-type'), mail, tel)
  if (b.place) who.append(element('p', 'Location: ' + b.place))
  if (b.notes) who.append(element('p', b.notes, 'booking-notes'))
  who.append(element('small', 'Requested ' + new Date(b.created).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })))
  const actions = element('div', '', 'booking-actions')
  const button = (label, cls, fn) => {
    const btn = element('button', label, cls)
    btn.type = 'button'
    btn.onclick = () => fn(btn)
    actions.append(btn)
  }
  if (b.status === 'pending') {
    button('Accept', 'primary', (btn) => changeBooking({ kind: 'decide', id: b.id, decision: 'accept' }, btn))
    button('Decline', 'text', (btn) => {
      if (confirm('Decline this request from ' + b.name + '? The time becomes available again.'))
        changeBooking({ kind: 'decide', id: b.id, decision: 'decline' }, btn)
    })
  } else if (b.status === 'confirmed') {
    const email = element('a', 'Email confirmation ↗', 'button')
    email.href = confirmationEmail(b)
    actions.append(email)
    button('Cancel booking', 'text', (btn) => {
      if (confirm('Cancel the booking for ' + b.name + ' on ' + longDate(b.date) + '? The time becomes available again.'))
        changeBooking({ kind: 'decide', id: b.id, decision: 'cancel' }, btn)
    })
  } else {
    button('Delete', 'text', (btn) => {
      if (confirm('Delete this request and the customer’s details permanently?'))
        changeBooking({ kind: 'delete', id: b.id }, btn)
    })
  }
  card.append(head, who, actions)
  return card
}
function renderBookings(data) {
  bookingData = data
  bookingBadge(data.pending)
  const list = byId('booking-list')
  const groups = [
    ['New requests', data.bookings.filter((b) => b.status === 'pending')],
    ['Upcoming confirmed', data.bookings.filter((b) => b.status === 'confirmed' && b.date >= data.today)],
    ['Past, declined and cancelled', data.bookings.filter((b) => b.status !== 'pending' && !(b.status === 'confirmed' && b.date >= data.today)).reverse()],
  ]
  list.replaceChildren()
  for (const [title, items] of groups) {
    if (!items.length && title !== 'New requests') continue
    list.append(element('h3', title + (items.length ? ' (' + items.length + ')' : ''), 'booking-group'))
    if (!items.length) list.append(element('p', 'No new requests right now.', 'booking-tip'))
    for (const b of items) list.append(bookingCard(b))
  }
  // My events
  const events = byId('event-list')
  events.replaceChildren(element('h3', data.events.length ? 'Coming up' : 'No events added yet.', 'booking-group'))
  for (const e of data.events) {
    const row = element('div', '', 'event-row')
    const allDay = e.start === 0 && e.finish === 1440
    row.append(
      element('strong', longDate(e.date)),
      element('span', allDay ? 'All day' : clock(e.start) + ' – ' + clock(e.finish)),
      element('span', e.title),
    )
    const remove = element('button', 'Remove', 'text')
    remove.type = 'button'
    remove.onclick = () => changeBooking({ kind: 'remove-event', id: e.id }, remove)
    row.append(remove)
    events.append(row)
  }
  // Hours & settings
  const s = data.settings
  const f = byId('hours-form')
  f.elements.open.checked = s.open
  for (const k of ['notice', 'horizon', 'minHours', 'maxHours', 'buffer']) f.elements[k].value = s[k]
  f.elements.types.value = s.types.join('\n')
  const week = byId('week')
  week.replaceChildren(
    ...days.map((day, i) => {
      const row = element('div', '', 'day-row')
      const label = element('label', '', 'check')
      const box = element('input')
      box.type = 'checkbox'
      box.name = 'day' + i
      box.checked = !!s.week[i]
      label.append(box, ' ' + day)
      const from = element('input')
      const to = element('input')
      for (const [input, value, name] of [
        [from, s.week[i]?.[0] ?? 540, 'from' + i],
        [to, s.week[i]?.[1] ?? 1260, 'to' + i],
      ]) {
        input.type = 'time'
        input.step = 900
        input.name = name
        input.value = toInput(value)
        input.disabled = !box.checked
        input.setAttribute('aria-label', day + (input === from ? ' opening time' : ' closing time'))
      }
      box.onchange = () => (from.disabled = to.disabled = !box.checked)
      row.append(label, from, element('span', 'to'), to)
      return row
    }),
  )
}
async function openBookings() {
  try {
    renderBookings(await request('bookings'))
    if (!dialogBookings.open) dialogBookings.showModal()
  } catch (err) {
    note(err.message)
  }
}
byId('open-bookings').onclick = openBookings
byId('close-bookings').onclick = () => dialogBookings.close()
const eventForm = byId('event-form')
eventForm.elements.allDay.onchange = () => (byId('event-times').hidden = eventForm.elements.allDay.checked)
eventForm.onsubmit = async (event) => {
  event.preventDefault()
  const f = eventForm.elements
  const ok = await changeBooking(
    {
      kind: 'event',
      title: f.title.value,
      date: f.date.value,
      allDay: f.allDay.checked,
      start: fromInput(f.start.value),
      finish: fromInput(f.finish.value),
    },
    eventForm.querySelector('button[type=submit]'),
  )
  if (ok) {
    f.title.value = ''
    note('Added to your calendar. Customers can no longer book that time.')
  }
}
byId('hours-form').onsubmit = async (event) => {
  event.preventDefault()
  const f = event.target.elements
  const settings = {
    open: f.open.checked,
    week: days.map((_, i) => (f['day' + i].checked ? [fromInput(f['from' + i].value), fromInput(f['to' + i].value)] : null)),
    notice: Number(f.notice.value),
    horizon: Number(f.horizon.value),
    minHours: Number(f.minHours.value),
    maxHours: Number(f.maxHours.value),
    buffer: Number(f.buffer.value),
    types: f.types.value.split('\n').map((t) => t.trim()).filter(Boolean),
  }
  if (await changeBooking({ kind: 'settings', settings }, event.target.querySelector('button[type=submit]')))
    note('Hours and settings saved. The booking page is updated.')
}
