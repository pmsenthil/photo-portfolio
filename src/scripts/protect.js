// Discourages saving the photographs: no "Save image" menu (right-click on computers,
// long-press on phones), no dragging photos out of the page, and no "Save page" shortcut.
// A website cannot stop screenshots; the watermark protects those.
const PHOTO = 'img, canvas, picture, video, .print, .panorama, [data-open]'
const isPhoto = (target) => target instanceof Element && !!target.closest(PHOTO)

let note
let timer = 0
function tell() {
  if (!note) {
    note = document.createElement('p')
    note.className = 'protect-note'
    note.setAttribute('role', 'status')
    note.textContent = '© PMSenthil Photography. The photographs on this site are protected. To use one, please ask by email.'
    document.body.append(note)
  }
  note.classList.add('show')
  clearTimeout(timer)
  timer = setTimeout(() => note.classList.remove('show'), 3200)
}

export function protectPhotos() {
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (!isPhoto(e.target)) return
      e.preventDefault()
      tell()
    },
    { capture: true },
  )
  document.addEventListener('dragstart', (e) => isPhoto(e.target) && e.preventDefault(), { capture: true })
  document.addEventListener('keydown', (e) => {
    // Ctrl+S / Cmd+S would save the whole page with its pictures.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      tell()
    }
  })
}
