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
