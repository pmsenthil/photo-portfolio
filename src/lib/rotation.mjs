// Daily cover rotation. Each album shows one of its visible photos as the cover,
// moving to the next photo every day at midnight Connecticut time and starting
// over after the last. An album with one photo always shows that photo.
// Rotation counts from the day the cover was last chosen in Studio
// (album.coverDay), or from the day rotation began.
export const ROTATION_START = '2026-12-15'
const ZONE = 'America/New_York'
const dayNumber = (date) => Math.round(Date.parse(date + 'T00:00:00Z') / 86400000)

export function connecticutDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function coverIndex(count, coverDay, now = new Date()) {
  if (!(count > 1)) return 0
  const start = /^\d{4}-\d{2}-\d{2}$/.test(coverDay || '') ? coverDay : ROTATION_START
  const days = dayNumber(connecticutDay(now)) - dayNumber(start)
  return ((days % count) + count) % count
}

export function coverOf(album, now = new Date()) {
  return album.photos[coverIndex(album.photos.length, album.coverDay, now)]
}
