'use strict'
const byId = (id) => document.getElementById(id)
const editor = byId('dialog'),
  form = byId('edit'),
  signin = byId('signin'),
  photo = byId('photo'),
  single = byId('picture-fields'),
  batch = byId('batch-fields'),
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
function note(message) {
  byId('toast').textContent = message
  clearTimeout(toastTimer)
  if (message) toastTimer = setTimeout(() => note(''), 6000)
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
  if (editor.open) editor.close()
  clearPreview()
  state = active = current = null
  form.reset()
  byId('grid').replaceChildren()
  byId('albums').replaceChildren()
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
function render(result, target) {
  const previous = target || result.active || active?.key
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
  byId('albums').replaceChildren(
    ...albums.map((a) => {
      const button = element('button', a.title, 'text')
      button.append(element('span', a.hidden ? 'Hidden' : String(a.photos.length)))
      if (a === active) button.setAttribute('aria-current', 'true')
      button.onclick = () => render(state, a.key)
      return button
    }),
  )
  byId('mobile').replaceChildren(
    ...albums.map((a) => new Option(a.title + (a.hidden ? ' · Hidden' : ''), a.key)),
  )
  byId('mobile').value = active.key
  byId('album-title').textContent = active.title
  byId('description').textContent = active.description
  const cover = active.photos.find((p) => !p.hidden)
  const count = active.photos.length
  byId('summary').textContent =
    (active.hidden ? 'Album hidden · ' : '') +
    (count
      ? count + (count === 1 ? ' photograph' : ' photographs') + ' · Select a photograph to edit it.'
      : 'Choose Add photos to start this album.')
  byId('grid').replaceChildren(
    ...active.photos.map((p) => {
      const button = element('button')
      const img = element('img')
      img.src = p.thumb
      img.alt = ''
      img.loading = 'lazy'
      const status = p.hidden ? 'Hidden · ' : p === cover ? 'Cover · ' : ''
      button.append(img, element('strong', p.title), element('small', status + 'Edit photograph'))
      button.onclick = () => openForm('picture', p)
      return button
    }),
  )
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
  action = kind
  current = record
  form.reset()
  clearPreview()
  const [title, type, confirmation, button] = forms[kind]
  byId('edit-title').textContent = title
  byId('confirm').textContent = confirmation || ''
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
async function webCopies(fields, img) {
  await img.decode()
  const w = img.naturalWidth,
    h = img.naturalHeight
  if (!w || !h) throw Error('Choose a readable photograph.')
  const canvas = element('canvas')
  const body = new FormData()
  body.set('fields', JSON.stringify(fields))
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
