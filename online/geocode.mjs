// Map positions for the Places page. Each place name a photo carries (for
// example "Avon" in "Connecticut") is looked up once with OpenStreetMap's free
// Nominatim service and remembered here. Only the place and region text is
// sent, never photos or camera GPS, and results are town-level positions.
// Lookups run in the background after a page is shown, at most one a second
// (Nominatim's usage policy), and failures are retried after a week.
import { resolveRegion } from '../src/lib/regions.mjs'

const RETRY = 7 * 86400000
const AGENT = 'PMSenthilPhotography/1.0 (+https://pmsenthilphotography.com/; pmsenthil@gmail.com)'

export const placeKey = (place, region) =>
  [place, region].map((v) => String(v || '').trim().toLowerCase()).join('|')

// The text sent to the lookup: the place and region as typed, with US state
// codes spelled out and "United States" added for US places ("Avon, CT" →
// "Avon, Connecticut, United States"). Places abroad go as typed, e.g.
// "Salem, Tamil Nadu, India" or "Oslo, Norway".
export function placeQuery(place, region) {
  const hit = resolveRegion(place, region)
  const parts = [place, region]
    .flatMap((v) => String(v || '').split(','))
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => (hit?.state && /^[A-Za-z]{2}$/.test(v) ? hit.state : v))
  if (hit?.state && !parts.some((v) => /^(usa?|u\.s\.a?\.?|united states( of america)?|america)$/i.test(v)))
    parts.push('United States')
  const seen = new Set()
  return parts.filter((v) => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase())).join(', ')
}

// A simpler second try: the first part of the place name and its country.
export function fallbackQuery(place, region) {
  const town = String(place || '').split(',')[0].trim()
  const hit = resolveRegion(place, region)
  if (!town || !hit) return null
  const parts = [town, hit.state, hit.state ? 'United States' : hit.country].filter(Boolean)
  return parts.filter((v, i) => parts.findIndex((w) => w.toLowerCase() === v.toLowerCase()) === i).join(', ')
}

export class Geocoder {
  constructor(sql, env = {}) {
    this.sql = sql
    this.url = env.GEOCODE_URL || 'https://nominatim.openstreetmap.org/search'
    this.running = null
    sql.exec(
      'CREATE TABLE IF NOT EXISTS places (key TEXT PRIMARY KEY, lng REAL, lat REAL, found INTEGER NOT NULL, checked INTEGER NOT NULL)',
    )
    // Added later: the search text used, so a place that wasn't found is tried
    // again straight away when the search text improves.
    const columns = sql.exec('PRAGMA table_info(places)').toArray().map((c) => c.name)
    if (!columns.includes('query'))
      try {
        sql.exec('ALTER TABLE places ADD COLUMN query TEXT')
      } catch {
        /* already added */
      }
  }
  // Known positions for these photos, and the places still to look up.
  positions(photos, now = Date.now()) {
    const wanted = new Map()
    for (const p of photos) if (p.place || p.region) wanted.set(placeKey(p.place, p.region), p)
    const known = {}
    const missing = []
    const rows = new Map(this.sql.exec('SELECT * FROM places').toArray().map((r) => [r.key, r]))
    for (const [key, p] of wanted) {
      const row = rows.get(key)
      if (row?.found) known[key] = [row.lng, row.lat]
      else {
        const query = placeQuery(p.place, p.region)
        if (!row || now - row.checked > RETRY || row.query !== query)
          missing.push({ key, query, fallback: fallbackQuery(p.place, p.region) })
      }
    }
    return { known, missing }
  }
  // Look up a few places, politely, one after another. Only one run at a time.
  lookup(missing, limit = 8) {
    if (this.running || !missing.length) return this.running
    this.running = (async () => {
      let sent = 0
      const search = async (q) => {
        if (sent++) await new Promise((r) => setTimeout(r, 1100))
        const url = new URL(this.url)
        url.search = new URLSearchParams({ q, format: 'jsonv2', limit: '1', 'accept-language': 'en' })
        const response = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json' } })
        if (!response.ok) throw new Error('lookup unavailable') // try again on a later visit
        const [first] = await response.json()
        const lng = Number(first?.lon),
          lat = Number(first?.lat)
        if (Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
          return [Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000] // about 100 m: town level
        return null
      }
      for (const { key, query, fallback } of missing.slice(0, limit)) {
        let hit = null
        try {
          hit = await search(query)
          // Not found as typed: try just the town and its country.
          if (!hit && fallback && fallback !== query) hit = await search(fallback)
        } catch {
          continue
        }
        this.sql.exec(
          'INSERT OR REPLACE INTO places (key,lng,lat,found,checked,query) VALUES (?,?,?,?,?,?)',
          key, hit?.[0] ?? null, hit?.[1] ?? null, hit ? 1 : 0, Date.now(), query,
        )
      }
    })().finally(() => (this.running = null))
    return this.running
  }
}
