import { $$, wrap, reduce, steps, swipe } from './util'

export function carousel(stage) {
  const root = stage.closest('#collections'),
    planes = $$('.plane', root),
    links = $$('.chosen', root)
  const count = links.length,
    cats = $$('[data-cat]', root)
  let selected = 0,
    renderer = null,
    onscreen = false,
    inFlight = false
  const images = planes.map((p) => p.querySelector('img'))
  const center = () => {
    const box = stage.getBoundingClientRect()
    return { box, mid: box.left + box.width / 2 }
  }
  function shift(n, animate = true) {
    if (!count) return
    selected = wrap(selected + n, count)
    for (let i = 0; i < count; i++) {
      const relative = wrap(i - selected, count)
      const delta = relative > count / 2 ? relative - count : relative
      planes[i].dataset.offset = delta
      links[i].hidden = i !== selected
    }
    for (const a of cats) {
      if (+a.dataset.cat === selected) a.setAttribute('aria-current', 'true')
      else a.removeAttribute('aria-current')
    }
    renderer?.move(n, animate)
  }
  const layout = matchMedia('(min-width: 761px)')
  async function init() {
    if (
      !onscreen ||
      !layout.matches ||
      reduce.matches ||
      !stage.clientHeight ||
      navigator.connection?.saveData
    ) {
      renderer?.pause()
      stage.classList.remove('rendered')
      return
    }
    if (renderer) {
      renderer.resize(selected)
      return
    }
    if (inFlight) return
    inFlight = true
    try {
      const { ribbon } = await import('./ribbon')
      for (const img of images) img.loading = 'eager'
      renderer = ribbon(stage, images)
      if (renderer) init()
    } catch (error) {
      stage.classList.remove('rendered')
      console.warn('Using the standard gallery.', error.message)
    } finally {
      inFlight = false
    }
  }
  shift(0, false)
  new IntersectionObserver(
    (entries) => {
      onscreen = entries[0].isIntersecting
      init()
    },
    { rootMargin: '160px' },
  ).observe(stage)
  new ResizeObserver(init).observe(stage)
  layout.addEventListener('change', init)
  reduce.addEventListener('change', init)
  root.addEventListener('modechange', init)
  stage.querySelector('canvas').addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    renderer?.pause()
    renderer = null
    stage.classList.remove('rendered')
  })
  stage.querySelector('canvas').addEventListener('webglcontextrestored', init)
  steps(root, shift)
  swipe(stage, shift, {
    move: (delta) => renderer?.drag(delta),
    stop: () => renderer?.drag(0),
    enabled: () => count > 1,
  })
  const visit = () => links[selected]?.click()
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      visit()
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      shift((e.key === 'Home' ? 0 : count - 1) - selected)
    }
  })
  const hit = (x) => {
    const { mid } = center()
    const half = stage.classList.contains('rendered')
      ? renderer.half()
      : images[selected].getBoundingClientRect().width / 2
    return count < 2 || Math.abs(x - mid) <= half + 12 ? 0 : x > mid ? 1 : -1
  }
  stage.addEventListener('click', (e) => {
    const target = hit(e.clientX)
    if (target) shift(target)
    else visit()
  })
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return
    const { box, mid } = center()
    stage.style.cursor = hit(e.clientX) === 0 ? 'pointer' : 'grab'
    renderer?.tilt((e.clientX - mid) / box.width, (e.clientY - box.top) / box.height - 0.5)
  })
  stage.addEventListener('pointerleave', () => renderer?.tilt(0, 0))
  // Horizontal trackpad motion moves the film. A vertical wheel always scrolls the page.
  let amount = 0,
    last = 0
  stage.addEventListener(
    'wheel',
    (e) => {
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
      if (e.ctrlKey || !dx || (!e.shiftKey && Math.abs(dx) < Math.abs(e.deltaY))) return
      e.preventDefault()
      e.stopPropagation()
      if (e.timeStamp - last > 180) amount = 0
      last = e.timeStamp
      if (amount === null) return
      amount += dx * (e.deltaMode === 1 ? 20 : 1)
      if (Math.abs(amount) > 26) {
        shift(Math.sign(amount))
        amount = null
      }
    },
    { passive: false },
  )
  return shift
}
