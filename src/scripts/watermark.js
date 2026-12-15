// Logo watermark shown over photographs that don't already have it built in.
// Photos uploaded through Studio after Dec 2026 carry the logo in the file
// itself (photo.stamped) and are left alone; their <img> has no data-wm.
export const LOGO = '/brand/watermark.png'
export const SHARE = 0.46 // logo width as a share of the photo width
export const STRENGTH = 0.25 // opacity

const marks = new WeakMap()
const watch =
  'ResizeObserver' in window
    ? new ResizeObserver((entries) => entries.forEach((e) => place(e.target)))
    : null

// Keep the logo centered on the picture itself, inside any mat or frame.
function place(img) {
  const mark = marks.get(img)
  if (!mark) return
  const on = img.hasAttribute('data-wm') && img.offsetWidth > 0
  mark.hidden = !on
  if (!on) return
  const s = getComputedStyle(img)
  const left = parseFloat(s.paddingLeft) || 0,
    top = parseFloat(s.paddingTop) || 0
  mark.style.left = img.offsetLeft + left + 'px'
  mark.style.top = img.offsetTop + top + 'px'
  mark.style.width = img.clientWidth - left - (parseFloat(s.paddingRight) || 0) + 'px'
  mark.style.height = img.clientHeight - top - (parseFloat(s.paddingBottom) || 0) + 'px'
}

export function watermark(img) {
  let mark = marks.get(img)
  if (!mark) {
    const parent = img.parentElement
    if (!parent) return
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative'
    mark = document.createElement('span')
    mark.className = 'wm'
    mark.setAttribute('aria-hidden', 'true')
    img.after(mark)
    marks.set(img, mark)
    watch?.observe(img)
    img.addEventListener('load', () => place(img))
  }
  place(img)
}

export function watermarkAll(selector) {
  const run = () => document.querySelectorAll(selector).forEach(watermark)
  run()
  addEventListener('resize', run, { passive: true })
  document.fonts?.ready.then(run)
}

// For the WebGL carousel: draw the photo with the logo into a canvas.
let logo
export function logoImage(onReady) {
  if (!logo) {
    logo = new Image()
    logo.src = LOGO
  }
  if (logo.complete && logo.naturalWidth) return logo
  logo.addEventListener('load', onReady, { once: true })
  return null
}
export function stamped(img, mark) {
  const scale = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const w = canvas.width * SHARE,
    h = (w * mark.naturalHeight) / mark.naturalWidth
  ctx.globalAlpha = STRENGTH
  ctx.drawImage(mark, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  return canvas
}
