const root = document.documentElement
root.classList.add('js')
try {
  if (localStorage.getItem('pm-motion') === 'reduce') root.classList.add('still')
  if (
    location.pathname === '/' &&
    !location.hash &&
    !sessionStorage.getItem('pm-intro') &&
    !root.classList.contains('still') &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    root.classList.add('premiere')
    sessionStorage.setItem('pm-intro', 'seen')
    setTimeout(() => root.classList.remove('premiere'), 2100)
  }
} catch {}
// A superseded navigation can skip a native cross-document transition.
for (const event of ['pageswap', 'pagereveal']) {
  addEventListener(event, (e) => {
    if (!e.viewTransition) return
    e.viewTransition.ready.catch(() => {})
    e.viewTransition.finished.catch(() => {})
    if (root.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches)
      e.viewTransition.skipTransition()
  })
}

// New input takes priority over an in-progress page or photograph reveal.
for (const event of ['pointerdown', 'keydown']) {
  addEventListener(event, () => document.activeViewTransition?.skipTransition(), { capture: true })
}
