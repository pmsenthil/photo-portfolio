import { $$, wrap, reduce, steps, swipe, setCounter } from './util'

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
    img.style.setProperty('--x', dx + 'px')
    img.style.setProperty('--y', dy + 'px')
  }
  function magnify(value) {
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
    img.srcset = p.srcset
    img.src = p.full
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
    index = wrap(index + dir, all.length)
    render(dir)
  }
  let activeTransition
  function change(fn, source) {
    if (!document.startViewTransition || reduce.matches || !source || !source.isConnected) {
      fn()
      return
    }
    const original = source.style.viewTransitionName
    let dest, previous
    source.style.viewTransitionName = 'print'
    const vt = document.startViewTransition(() => {
      source.style.viewTransitionName = original
      fn()
      dest = modal.open ? img : trigger?.querySelector('img')
      if (dest) {
        previous = dest.style.viewTransitionName
        dest.style.viewTransitionName = 'print'
      }
    })
    activeTransition = vt
    const restore = () => {
      if (activeTransition !== vt) return
      if (dest) dest.style.viewTransitionName = previous
      activeTransition = null
    }
    vt.ready.then(restore, restore)
    vt.finished.catch(() => {})
  }
  function close() {
    if (!modal.open) return
    details(false)
    magnify(false)
    const back = trigger?.dataset.open === all[index].id && trigger?.querySelector('img')
    change(
      () => {
        modal.close()
        trigger?.focus({ preventScroll: true })
      },
      back ? img : null,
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
      change(() => {
        modal.showModal()
        render()
      }, el.querySelector('img'))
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
