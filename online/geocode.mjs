// Map positions for the Places page. Each place name a photo carries (for
// example "Avon" in "Connecticut") is looked up once with OpenStreetMap's free
// Nominatim service and remembered here. Only the place and region text is
// sent, never photos or camera GPS, and results are town-level positions.
// Lookups run in the background after a page is shown, at most one a second
// (Nominatim's usage policy), and failures are retried after a week.
const STATES = new Set(
  'Alabama Alaska Arizona Arkansas California Colorado Connecticut Delaware Florida Georgia Hawaii Idaho Illinois Indiana Iowa Kansas Kentucky Louisiana Maine Maryland Massachusetts Michigan Minnesota Mississippi Missouri Montana Nebraska Nevada Ohio Oklahoma Oregon Pennsylvania Tennessee Texas Utah Vermont Virginia Washington Wisconsin Wyoming'
    .split(' ')
    .concat(['New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Rhode Island', 'South Carolina', 'South Dakota', 'West Virginia', 'District of Columbia']),
)
const RETRY = 7 * 86400000
const AGENT = 'PMSenthilPhotography/1.0 (+https://pmsenthilphotography.com/; pmsenthil@gmail.com)'

export const placeKey = (place, region) =>
  [place, region].map((v) => String(v || '').trim().toLowerCase()).join('|')

export function placeQuery(place, region) {
  const parts = [place, region].map((v) => String(v || '').trim()).filter(Boolean)
  if (STATES.has(String(region || '').trim())) parts.push('United States')
  return [...new Set(parts)].join(', ')
}

export class Geocoder {
  constructor(sql, env = {}) {
    this.sql = sql
    this.url = env.GEOCODE_URL || 'https://nominatim.openstreetmap.org/search'
    this.running = null
    sql.exec(
      'CREATE TABLE IF NOT EXISTS places (key TEXT PRIMARY KEY, lng REAL, lat REAL, found INTEGER NOT NULL, checked INTEGER NOT NULL)',
    )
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
      else if (!row || now - row.checked > RETRY) missing.push({ key, query: placeQuery(p.place, p.region) })
    }
    return { known, missing }
  }
  // Look up a few places, politely, one after another. Only one run at a time.
  lookup(missing, limit = 8) {
    if (this.running || !missing.length) return this.running
    this.running = (async () => {
      for (const [i, { key, query }] of missing.slice(0, limit).entries()) {
        if (i) await new Promise((r) => setTimeout(r, 1100))
        let hit = null
        try {
          const url = new URL(this.url)
          url.search = new URLSearchParams({ q: query, format: 'jsonv2', limit: '1', 'accept-language': 'en' })
          const response = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json' } })
          if (!response.ok) continue // try again on a later visit
          const [first] = await response.json()
          const lng = Number(first?.lon),
            lat = Number(first?.lat)
          if (Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
            hit = [Math.round(lng * 1000) / 1000, Math.round(lat * 1000) / 1000] // about 100 m: town level
        } catch {
          continue
        }
        this.sql.exec(
          'INSERT OR REPLACE INTO places (key,lng,lat,found,checked) VALUES (?,?,?,?,?)',
          key, hit?.[0] ?? null, hit?.[1] ?? null, hit ? 1 : 0, Date.now(),
        )
      }
    })().finally(() => (this.running = null))
    return this.running
  }
}
