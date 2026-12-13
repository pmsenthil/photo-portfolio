'use strict'
const byId = (id) => document.getElementById(id)
const editor = byId('dialog'),
  form = byId('edit'),
  signin = byId('signin'),
  photo = byId('photo')
let state,
  active,
  current,
  action,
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
    throw Error('Studio could not connect. Check your connection and reload to see the latest draft.')
  }
  if (response.status === 401 && path !== 'login')
    lock(path === 'library' ? '' : 'Please sign in again to continue.')
  if (!response.ok) throw Error(result.error || 'Please try again.')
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
      : 'Choose Add photograph to start this album.')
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
  upload: ['Add photograph', 'picture'],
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
photo.onchange = async () => {
  const file = photo.files[0]
  if (objectURL) URL.revokeObjectURL(objectURL)
  const preview = byId('image')
  preview.hidden = true
  byId('feedback').textContent = ''
  if (!file) return
  if (file.size > 80 * 1024 * 1024) {
    photo.value = ''
    return problem('Choose a photograph under 80 MB.')
  }
  objectURL = URL.createObjectURL(file)
  preview.src = objectURL
  const title = byId('picture-fields').querySelector('[name=title]')
  if (!title.value || title.value === title.dataset.auto) {
    const raw = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/^\d+[-_ ]+/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 100)
    title.value = title.dataset.auto = raw
  }
  try {
    await preview.decode()
    preview.hidden = false
  } catch {
    if (photo.files[0] === file)
      problem('Your browser could not read this file. Please export it as JPG and try again.')
  }
}
async function webCopies(fields) {
  const img = byId('image')
  try {
    await img.decode()
  } catch {
    throw Error('Select a JPG, PNG, WebP or AVIF photograph that your browser can display.')
  }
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
    if (photo.files.length !== 1) throw Error('Select a photograph again.')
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
  saving = true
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
  const submit = byId('save')
  submit.textContent = busyText
  byId('feedback').textContent = ''
  try {
    const route = kind === 'upload' ? kind : forms[kind][1] ? 'save' : kind
    if (kind === 'upload') problem('Preparing web copies on this device…')
    const payload = kind === 'upload' ? await webCopies(fields) : fields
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
