import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { lightbox } from './viewer'
import { $$, wrap, reduce, swipe, steps, setCounter } from './util'
import { carousel } from './carousel'
import { watermarkAll } from './watermark'
import { protectPhotos } from './protect'

const find = (q) => document.querySelector(q)
const skip = () => document.documentElement.classList.remove('premiere')
find('[data-skip]')?.addEventListener('click', skip)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'Tab') skip()
})
const menu = find('#navigation'),
  opener = find('.menu-trigger')
opener.onclick = () => {
  menu.showModal()
  opener.setAttribute('aria-expanded', 'true')
}
menu.addEventListener('close', () => opener.setAttribute('aria-expanded', 'false'))
menu.addEventListener('click', (e) => {
  if (e.target.closest('a,button')) menu.close()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    skip()
    menu.close()
  }
})
const header = find('[data-header]'),
  hero = find('.hero')
function onScroll() {
  if (!hero) return
  const y = window.scrollY,
    h = hero.offsetHeight
  header.classList.toggle('solid', y > Math.min(h * 0.3, 155))
  if (y < h + 10 || !document.body.style.getPropertyValue('--arrival')) {
    document.body.style.setProperty(
      '--arrival',
      reduce.matches ? '1' : String(Math.min(1, Math.max(0, (y / h - 0.12) * 1.55))),
    )
    hero.style.setProperty('--drift', reduce.matches ? '0px' : y * 0.15 + 'px')
    hero.style.setProperty(
      '--remaining',
      reduce.matches ? '1' : String(Math.max(0, Math.min(1, 1.7 - (y / h) * 2.6))),
    )
  } else document.body.style.setProperty('--arrival', '1')
}
window.addEventListener('scroll', onScroll, { passive: true })
window.addEventListener('resize', onScroll)
onScroll()
let lenis
const motion = () => {
  lenis?.destroy()
  lenis = null
  if (!reduce.matches && matchMedia('(pointer:fine)').matches) {
    lenis = new Lenis({
      autoRaf: true,
      lerp: 0.115,
      smoothWheel: true,
      anchors: true,
      allowNestedScroll: true,
      prevent: () => !!document.querySelector('dialog[open]'),
    })
  }
  onScroll()
}
motion()
reduce.addEventListener('change', motion)
const modal = find('#viewer')
if (modal) lightbox(modal)
for (const root of $$('[data-switch]')) {
  const buttons = $$('[data-mode]', root)
  const select = (mode) => {
    root.dataset.mode = mode
    for (const b of buttons) b.setAttribute('aria-pressed', String(mode === b.dataset.mode))
    if (hero && root.id === 'collections' && Math.abs(root.getBoundingClientRect().top) > 2) {
      if (lenis) lenis.scrollTo(root, { immediate: true })
      else root.scrollIntoView()
    }
    root.dispatchEvent(new Event('modechange'))
  }
  for (const b of buttons)
    b.onclick = () => {
      if (root.dataset.mode === b.dataset.mode) return
      // Change the interactive DOM synchronously. Animate only the incoming
      // photographs, so the next click can open one immediately.
      select(b.dataset.mode)
      if (reduce.matches) return
      const panel = root.querySelector('[data-' + b.dataset.mode + ']')
      const items = b.dataset.mode === 'index' ? [...panel.children].slice(0, 12) : [panel]
      items.forEach((item, i) =>
        item.animate(
          [
            { opacity: 0, clipPath: 'inset(0 0 9% 0)' },
            { opacity: 1, clipPath: 'inset(0)' },
          ],
          { fill: 'backwards', duration: 480, delay: i * 28, easing: 'cubic-bezier(.19,.82,.19,1)' },
        ),
      )
    }
}
function deck(root, frames, labels, stage) {
  let i = 0
  const advance = (dir) => {
    if (frames.length <= 1) return
    i = wrap(i + dir, frames.length)
    frames.forEach((el, j) => {
      if (root === hero || root === covers) {
        el.classList.toggle('is-current', i === j)
        el.setAttribute('aria-hidden', String(i !== j))
        el.tabIndex = i === j ? 0 : -1
      } else el.hidden = i !== j
      labels[j].hidden = i !== j
    })
    setCounter(root, i)
  }
  steps(root, advance)
  swipe(stage, advance)
  return advance
}
const moveHero = hero && deck(hero, $$('.hero-frame'), $$('.hero-caption>div'), find('.hero-frames'))
const album = find('.album-gallery')
const moveAlbum =
  album && deck(album, $$('.album-frames a'), $$('.album-caption [aria-live] a'), find('.album-frames'))
// About page: cover slideshow. It advances on its own every few seconds, and
// pauses while a visitor points at it, uses its controls, opens a photo or
// leaves the tab. With reduced motion it only moves when asked.
const covers = find('[data-covers]')
if (covers) {
  const move = deck(covers, $$('.cover-frame'), $$('.covers [aria-live]>div'), find('.cover-frames'))
  let timer = 0,
    held = false
  const schedule = () => {
    clearTimeout(timer)
    if (!held && !reduce.matches && !document.hidden && !modal?.open)
      timer = setTimeout(() => {
        move(1)
        schedule()
      }, 5500)
  }
  const hold = (value) => () => {
    held = value
    schedule()
  }
  covers.addEventListener('pointerenter', hold(true))
  covers.addEventListener('pointerleave', hold(false))
  covers.addEventListener('focusin', hold(true))
  covers.addEventListener('focusout', hold(false))
  covers.addEventListener('click', schedule)
  document.addEventListener('visibilitychange', schedule)
  modal?.addEventListener('close', schedule)
  reduce.addEventListener('change', schedule)
  schedule()
}
// Album Index view on computers and tablets: size the grid so every photo,
// with its title, fits on one screen below the album heading. More photos
// means smaller prints. Phones keep the normal scrolling grid.
// Album pages on computers and tablets fit on one screen, without scrolling:
// heading, photos, captions, collection links and footer. Phones scroll.
const albumPage = find('article.album')
const wide = matchMedia('(min-width: 681px)')
if (albumPage) {
  const html = document.documentElement
  const frames = find('.album-frames')
  const fitPage = () => {
    html.classList.toggle('fit-album', wide.matches)
    if (!frames) return
    frames.style.height = ''
    if (!wide.matches || albumPage.dataset.mode !== 'gallery') return
    // Shrink the photo area by exactly the amount that would need scrolling.
    const extra = html.scrollHeight - innerHeight
    if (extra > 0) frames.style.height = Math.max(frames.clientHeight - extra, 240) + 'px'
  }
  fitPage()
  addEventListener('resize', fitPage, { passive: true })
  wide.addEventListener('change', fitPage)
  albumPage.addEventListener('modechange', fitPage)
  document.fonts?.ready.then(fitPage)
}
const sheet = find('.album .contact-sheet')
if (sheet) {
  const fit = () => {
    const items = [...sheet.children]
    // Use the typical photo shape in this album to choose the layout.
    const ratios = items
      .map((a) => {
        const img = a.querySelector('img')
        return img ? img.width / img.height : 1.5
      })
      .sort((x, y) => x - y)
    const ratio = ratios[Math.floor(ratios.length / 2)] || 1.5
    sheet.classList.remove('fitted')
    if (!wide.matches || !sheet.offsetParent || !items.length) return
    const gapX = 22,
      gapY = 18,
      label = 30
    const box = sheet.getBoundingClientRect()
    const top = box.top + scrollY
    // Leave room for the collection links and footer below the grid.
    const below = document.documentElement.scrollHeight - (box.bottom + scrollY)
    const width = sheet.clientWidth
    const height = innerHeight - top - below - 22 - 20
    let best = null
    for (let cols = 1; cols <= items.length; cols++) {
      const rows = Math.ceil(items.length / cols)
      const cellW = (width - (cols - 1) * gapX) / cols
      const cellH = (height - (rows - 1) * gapY) / rows - label
      if (cellH <= 0) continue
      const size = Math.min(cellW, cellH * ratio)
      if (!best || size > best.size) best = { size, cols, cellH }
    }
    // With a very large album the prints would become too small to see;
    // keep a usable size and let the page scroll instead.
    const cellH = Math.max(best?.cellH || 0, 56)
    const cols = best?.cols || Math.max(1, Math.floor(width / (56 * ratio)))
    sheet.style.setProperty('--cols', cols)
    sheet.style.setProperty('--cell-h', Math.floor(cellH) + 'px')
    sheet.classList.add('fitted')
  }
  fit()
  addEventListener('resize', fit, { passive: true })
  wide.addEventListener('change', fit)
  sheet.closest('[data-switch]')?.addEventListener('modechange', fit)
  document.fonts?.ready.then(fit)
}
const stage = find('.stage')
const moveStage = stage && carousel(stage)
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || find('dialog[open]')) return
  const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
  if (!delta) return
  const next =
    hero && hero.getBoundingClientRect().bottom > innerHeight * 0.5
      ? moveHero
      : stage?.clientHeight
        ? moveStage
        : album?.clientHeight
          ? moveAlbum
          : null
  if (next) {
    e.preventDefault()
    next(delta)
  }
})
const cursor = find('#cursor')
if (matchMedia('(pointer:fine)').matches) {
  document.addEventListener(
    'pointermove',
    (e) => {
      const show =
        !reduce.matches && e.pointerType === 'mouse' && !e.buttons && e.target.closest('[data-open] img')
      cursor.classList.toggle('visible', !!show)
      document.body.classList.toggle('custom-pointer', !!show)
      if (show) cursor.style.transform = 'translate3d(' + e.clientX + 'px,' + e.clientY + 'px,0)'
    },
    { passive: true },
  )
  document.addEventListener('pointerleave', () => cursor.classList.remove('visible'))
  document.addEventListener('click', () => cursor.classList.remove('visible'))
  window.addEventListener('scroll', () => cursor.classList.remove('visible'), { passive: true })
}
const copy = find('[data-copy]')
if (copy)
  copy.onclick = async () => {
    const feedback = copy.nextElementSibling
    try {
      await navigator.clipboard.writeText(copy.previousElementSibling.textContent)
      feedback.textContent = 'Email copied'
    } catch {
      feedback.textContent = 'Select the address to copy it'
    }
    setTimeout(() => (feedback.textContent = ''), 2400)
  }

// Logo watermark over photos on album pages, the homepage and the About slideshow.
protectPhotos()
watermarkAll(
  '.album-frames img[data-wm], .contact-sheet img[data-wm], .cover-frame img[data-wm], .plane img[data-wm], .hero-frame img[data-wm]',
)
