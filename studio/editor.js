const get = (selector) => document.querySelector(selector)
const dialog = get('dialog'),
  form = get('form'),
  select = get('#albums'),
  statusText = get('#status')
const upload = get('[name="upload"]'),
  preview = get('#image')
let library,
  active,
  action,
  busy = false,
  current,
  objectURL,
  timer
const button = (text, fn) => {
  const b = document.createElement('button')
  b.textContent = text
  b.onclick = fn
  return b
}
function render(key) {
  select.replaceChildren(...library.albums.map((a) => new Option(a.title, a.key)))
  active = library.albums.find((a) => a.key === key) || library.albums[0]
  get('#collection').hidden = !active
  if (!active) return
  select.value = active.key
  get('#collection h2').textContent = active.title
  get('#description').textContent = active.description
  get('#empty').hidden = !!active.photos.length
  const tiles = active.photos.map((p, i) => {
    const edit = button(p.title, () => editForm('picture', p))
    const img = document.createElement('img'),
      note = document.createElement('span')
    img.src = p.thumb
    img.alt = p.alt
    img.loading = 'lazy'
    note.textContent = (i === 0 ? 'Cover · ' : '') + 'Edit photograph'
    edit.prepend(img)
    edit.append(note)
    return edit
  })
  get('#photos').replaceChildren(...tiles)
}
function editForm(kind, record = {}) {
  current = record
  action = kind
  const names = {
    picture: 'Edit photograph',
    upload: 'Add photograph',
    create: 'New album',
    album: 'Edit album',
    profile: 'Edit profile',
  }
  form.reset()
  get('form h2').textContent = names[kind]
  get('#message').textContent = ''
  get('details').open = false
  for (const fieldset of form.querySelectorAll('fieldset')) {
    const type = { create: 'album', upload: 'picture' }[kind] || kind
    fieldset.disabled = fieldset.hidden = fieldset.id !== type + '-fields'
    if (fieldset.disabled) continue
    for (const input of fieldset.elements) {
      if (input.type === 'checkbox') input.checked = !!record.id && record.id === active?.photos[0]?.id
      else if (input.type !== 'file') input.value = record[input.name] || ''
    }
  }
  get('#upload').hidden = kind !== 'upload'
  upload.required = kind === 'upload'
  preview.hidden = !record.src
  if (record.src) preview.src = record.src
  else preview.removeAttribute('src')
  dialog.showModal()
  dialog.scrollTop = 0
}
upload.onchange = () => {
  const file = upload.files[0]
  if (objectURL) URL.revokeObjectURL(objectURL)
  preview.hidden = !file
  if (!file) return
  objectURL = URL.createObjectURL(file)
  preview.src = objectURL
  const title = get('#picture-fields [name="title"]')
  if (!title.value)
    title.value = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/^\d+[-_ ]+/, '')
      .replace(/[_-]/g, ' ')
}
select.onchange = () => render(select.value)
get('#new').onclick = () => editForm('create')
get('#rename').onclick = () => editForm('album', active)
get('#about').onclick = () => editForm('profile', library.profile)
get('#add').onclick = () => editForm('upload')
get('#cancel').onclick = () => dialog.close()
dialog.oncancel = (e) => {
  if (busy) e.preventDefault()
}
dialog.onclose = () => {
  if (objectURL) URL.revokeObjectURL(objectURL)
}
form.onsubmit = async (event) => {
  event.preventDefault()
  if (busy) return
  busy = true
  const data = Object.fromEntries(new FormData(form))
  const file = data.upload
  delete data.upload
  const payload = new FormData()
  if (action === 'upload') payload.append('upload', file)
  payload.append(
    'values',
    JSON.stringify({
      ...data,
      action,
      key: active?.key,
      file: action === 'upload' ? file.name : current.file,
    }),
  )
  get('#message').textContent = 'Preparing the photographs and rebuilding the preview…'
  for (const b of form.querySelectorAll('button')) b.disabled = true
  try {
    const result = await fetch('save', { method: 'POST', headers: { 'X-Studio': 'local' }, body: payload })
    const json = await result.json()
    if (!result.ok) throw new Error(json.error || 'Could not save.')
    library = json.library
    render(json.active || active?.key)
    dialog.close()
    statusText.textContent = 'Saved on this computer. Your preview is ready.'
    clearTimeout(timer)
    timer = setTimeout(() => (statusText.textContent = ''), 5000)
  } catch (e) {
    get('#message').textContent = e.message
  } finally {
    busy = false
    for (const b of form.querySelectorAll('button')) b.disabled = false
  }
}
fetch('library')
  .then((r) => r.json())
  .then((data) => {
    library = data
    render()
  })
  .catch(() => (statusText.textContent = 'Start Studio and reload this page.'))
