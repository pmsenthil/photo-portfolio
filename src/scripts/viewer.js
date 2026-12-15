import { $$, wrap, reduce, steps, swipe, setCounter } from './util'
import { watermark, STRENGTH } from './watermark'

export function lightbox(modal) {
  const all = JSON.parse(modal.dataset.photos)
  const get = (q) => modal.querySelector(q)
  const img = get('[data-print]'),
    stage = get('.viewer-stage'),
    zoomButton = get('[data-zoom]')
  const info = get('[data-info]'),
    panel = get('#details')
  let index = 0,
    zoom = false,
    start = null,
    dx = 0,
    dy = 0,
    trigger = null
  const place = (x, y) => {
    const w = stage.clientWidth,
      h = stage.clientHeight,
      p = all[index],
      fit = Math.min(w / p.width, h / p.height)
    const bound = (v, m) => Math.sign(v) * Math.min(Math.abs(v), Math.max(m, 0))
    dx = bound(x, p.width * fit - w / 2)
    dy = bound(y, p.height * fit - h / 2)
    // Set on the stage so the photo and its watermark move together.
    stage.style.setProperty('--x', dx + 'px')
    stage.style.setProperty('--y', dy + 'px')
  }
  function magnify(value) {
    if (value) reveal?.cancel()
    zoom = value
    img.sizes = value ? '200vw' : '100vw'
    zoomButton.setAttribute('aria-pressed', String(value))
    zoomButton.setAttribute('aria-label', value ? 'Zoom out' : 'Zoom in')
    modal.classList.toggle('zoomed', value)
    place(0, 0)
  }
  function details(value) {
    panel.hidden = !value
    info.setAttribute('aria-expanded', String(value))
  }
  function render(dir = 0) {
    const p = all[index]
    magnify(false)
    img.alt = p.alt
    // The frame is sized to the photo's own shape, so it hugs the picture.
    img.style.setProperty('--ratio', String(p.width / p.height))
    img.srcset = p.srcset
    img.src = p.full
    img.toggleAttribute('data-wm', !p.stamped)
    watermark(img)
    // Let the logo appear once the photo has settled into place.
    img.nextElementSibling?.animate?.([{ opacity: 0 }, { opacity: STRENGTH }], {
      duration: 400,
      delay: reduce.matches ? 0 : 450,
      fill: 'backwards',
    })
    if (dir && !reduce.matches)
      img.animate(
        [
          { opacity: 0, transform: 'translateX(' + dir * 22 + 'px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 430, easing: 'ease-out' },
      )
    get('[data-name]').textContent = p.title
    get('[data-position]').textContent = ' · ' + (index + 1) + ' of ' + all.length
    get('[data-album]').textContent = p.album
    get('[data-album]').href = p.link
    get('#details h2').textContent = p.title
    get('[data-caption]').textContent = p.caption || p.alt
    const fields = {
      Collection: p.album,
      Place: p.place,
      Camera: p.camera,
      Image: p.width + ' × ' + p.height,
      'Original title': p.sourceTitle,
    }
    const dl = get('dl')
    dl.replaceChildren()
    for (const [key, value] of Object.entries(fields)) {
      if (!value) continue
      const dt = document.createElement('dt'),
        dd = document.createElement('dd')
      dt.textContent = key
      dd.textContent = value
      dl.append(dt, dd)
    }
    setCounter(modal, index)
  }
  function step(dir) {
    if (all.length < 2) return
    reveal?.cancel()
    index = wrap(index + dir, all.length)
    render(dir)
  }
  // Fit the actual photographic frame, excluding any letterboxing. The dialog's
  // native focus trap opens and closes immediately, even during rapid input.
  function openingTransform(source) {
    if (reduce.matches || !source?.isConnected) return
    const rect = source.getBoundingClientRect()
    const p = all[index]
    if (!rect.width || !rect.height) return
    const fit = Math.min(innerWidth / p.width, innerHeight / p.height)
    const scale = Math.min(rect.width / p.width, rect.height / p.height) / fit
    const dx = rect.left + rect.width / 2 - innerWidth / 2
    const dy = rect.top + rect.height / 2 - innerHeight / 2
    return 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(' + scale + ')'
  }
  let reveal
  function open(source) {
    const from = openingTransform(source)
    modal.showModal()
    render()
    if (from) {
      reveal = img.animate([{ transform: from }, { transform: 'none' }], {
        duration: 540,
        easing: 'cubic-bezier(.19,.82,.19,1)',
      })
    }
  }
  function close() {
    if (!modal.open) return
    reveal?.cancel()
    details(false)
    magnify(false)
    modal.close()
    trigger?.focus({ preventScroll: true })
    const back = trigger?.dataset.open === all[index].id && trigger?.querySelector('img')
    const to = openingTransform(back)
    if (!to || !img.complete || !img.naturalWidth) return
    // A temporary, non-interactive image moves back to the index, leaving
    // the underlying controls available throughout the animation.
    const returning = new Image()
    returning.alt = ''
    returning.src = img.currentSrc
    returning.className = 'returning-print'
    document.body.append(returning)
    const animation = returning.animate([{ transform: 'none' }, { transform: to, opacity: 0 }], {
      duration: 430,
      easing: 'cubic-bezier(.19,.82,.19,1)',
    })
    animation.finished.then(
      () => returning.remove(),
      () => returning.remove(),
    )
  }
  for (const el of $$('[data-open]')) {
    el.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return
      const found = all.findIndex((p) => p.id === el.dataset.open)
      if (found < 0) return
      event.preventDefault()
      index = found
      trigger = el
      open(el.querySelector('img'))
    })
  }
  get('[data-close]').onclick = close
  info.onclick = () => details(panel.hidden)
  get('#details button').onclick = () => {
    details(false)
    info.focus()
  }
  zoomButton.onclick = () => magnify(!zoom)
  modal.addEventListener('cancel', (e) => {
    e.preventDefault()
    if (!panel.hidden) details(false)
    else if (zoom) magnify(false)
    else close()
  })
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      step(e.key === 'ArrowLeft' ? -1 : 1)
    }
    if (e.key === 'i') details(panel.hidden)
    if (e.key === '+' || e.key === '-') magnify(e.key === '+')
  })
  steps(modal, step)
  swipe(stage, step, { enabled: () => !zoom })
  let moved = false
  stage.addEventListener('pointerdown', (e) => {
    moved = false
    if (!zoom) return
    start = [e.clientX - dx, e.clientY - dy]
    stage.setPointerCapture(e.pointerId)
  })
  stage.addEventListener('pointermove', (e) => {
    if (!start) return
    const x = e.clientX - start[0],
      y = e.clientY - start[1]
    if (Math.hypot(x - dx, y - dy) > 2) moved = true
    place(x, y)
  })
  stage.onpointerup = stage.onpointercancel = () => {
    start = null
  }
  stage.addEventListener('click', () => {
    if (moved) return
    if (!panel.hidden) details(false)
    else zoomButton.click()
  })
}
