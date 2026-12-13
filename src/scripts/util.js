const system = matchMedia('(prefers-reduced-motion: reduce)')
export const reduce = new EventTarget()
const button = document.querySelector('[data-motion]')
function refresh() {
  reduce.matches = system.matches || document.documentElement.classList.contains('still')
  button.hidden = system.matches
  button.textContent = reduce.matches ? 'Enable motion' : 'Reduce motion'
  reduce.dispatchEvent(new Event('change'))
}
button.addEventListener('click', () => {
  const off = document.documentElement.classList.toggle('still')
  try {
    localStorage.setItem('pm-motion', off ? 'reduce' : 'full')
  } catch {}
  refresh()
})
system.addEventListener('change', refresh)
refresh()
export const wrap = (i, n) => ((i % n) + n) % n
export const $$ = (q, root = document) => [...root.querySelectorAll(q)]
export function setCounter(root, i) {
  const number = root.querySelector('[data-number]')
  if (number) number.textContent = String(i + 1).padStart(2, '0')
  root.style.setProperty('--at', i)
}
export function steps(root, step) {
  $$('[data-step]', root).forEach((el) => el.addEventListener('click', () => step(Number(el.dataset.step))))
}
// Horizontal gestures only. Native vertical/pinch gestures remain available.
export function swipe(el, go, { move, stop, enabled = () => true } = {}) {
  let start = null,
    blocked = false
  el.addEventListener('dragstart', (e) => e.preventDefault())
  el.addEventListener('pointerdown', (e) => {
    blocked = false
    if (!e.isPrimary || !enabled() || e.button !== 0) {
      start = null
      return
    }
    start = { x: e.clientX, y: e.clientY, t: e.timeStamp }
  })
  el.addEventListener('pointermove', (e) => {
    if (!start) return
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y
    if (!blocked && Math.abs(dy) > Math.abs(dx) + 7) {
      start = null
      return
    }
    if (!blocked && Math.abs(dx) > 8) {
      blocked = true
      el.setPointerCapture(e.pointerId)
      el.classList.add('dragging')
    }
    if (blocked) move?.(dx)
  })
  const end = (e) => {
    if (!start) return
    const dx = e.clientX - start.x,
      speed = dx / Math.max(40, e.timeStamp - start.t)
    el.classList.remove('dragging')
    start = null
    if (blocked && e.type === 'pointerup' && (Math.abs(dx) > 40 || Math.abs(speed) > 0.34))
      go(dx < 0 ? 1 : -1)
    stop?.()
  }
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)
  el.addEventListener(
    'click',
    (e) => {
      if (blocked) {
        e.preventDefault()
        e.stopImmediatePropagation()
        blocked = false
      }
    },
    true,
  )
}
