// Private visitor statistics, shown only in Studio.
//
// No cookies and no third-party service. Only daily totals are kept: page
// views, visitors, and counts by page, country, referring website and device.
// A visitor is told apart within one day by a hash of their IP address and
// browser with a random daily salt; the salt and hashes are deleted the next
// day, so visits cannot be linked across days and no IP address is stored.
import { today } from './booking.mjs'

export const BOT =
  /bot|crawl|spider|slurp|archiver|preview|facebookexternalhit|whatsapp|telegram|discord|slack|embedly|headless|lighthouse|pagespeed|pingdom|uptime|monitor|curl|wget|python|httpclient|go-http|node-fetch|axios|java\/|scrapy|semrush|ahrefs|bingpreview/i
const KEEP_DAYS = 400
const KINDS = ['page', 'country', 'referrer', 'device']

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
const dayBefore = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10)

export function device(ua) {
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua)) return 'Tablet'
  if (/Mobi|iPhone|iPod|Android|Phone/i.test(ua)) return 'Phone'
  return 'Computer'
}

// The website a visitor came from, as a plain name ("Google", "instagram.com").
export function source(referrer, ownHost) {
  let host
  try {
    host = new URL(referrer).hostname.toLowerCase().replace(/^(www|m|l|lm|mobile)\./, '')
  } catch {
    return 'Direct or bookmark'
  }
  if (!host || host === ownHost.replace(/^www\./, '')) return null // a click within the site
  const named = [
    [/(^|\.)google\./, 'Google'],
    [/(^|\.)bing\.com$/, 'Bing'],
    [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
    [/(^|\.)yahoo\./, 'Yahoo'],
    [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'],
    [/(^|\.)instagram\.com$/, 'Instagram'],
    [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
    [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X (Twitter)'],
    [/(^|\.)linkedin\.com$/, 'LinkedIn'],
    [/(^|\.)pinterest\./, 'Pinterest'],
    [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  ]
  for (const [pattern, name] of named) if (pattern.test(host)) return name
  return host.slice(0, 80)
}

export class Visits {
  constructor(sql) {
    this.sql = sql
    sql.exec('CREATE TABLE IF NOT EXISTS visit_days (day TEXT PRIMARY KEY, views INTEGER NOT NULL, visitors INTEGER NOT NULL)')
    sql.exec(
      'CREATE TABLE IF NOT EXISTS visit_counts (day TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind, name))',
    )
    sql.exec('CREATE TABLE IF NOT EXISTS visit_seen (day TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (day, hash))')
    sql.exec('CREATE TABLE IF NOT EXISTS visit_salt (day TEXT PRIMARY KEY, salt TEXT NOT NULL)')
  }

  /** Should this request be counted? (Real browsers loading a public page.) */
  countable(request) {
    if (request.method !== 'GET') return false
    const ua = request.headers.get('User-Agent') || ''
    if (!ua || BOT.test(ua)) return false
    const purpose = request.headers.get('Sec-Purpose') || request.headers.get('Purpose') || ''
    if (/prefetch|prerender/i.test(purpose)) return false
    return true
  }

  async record(request, path, now = new Date()) {
    const day = today(now)
    const url = new URL(request.url)
    const ua = request.headers.get('User-Agent') || ''
    const ip = request.headers.get('CF-Connecting-IP') || ''
    // Keep only today's salt and hashes; old totals expire after about 13 months.
    this.sql.exec('DELETE FROM visit_seen WHERE day<>?', day)
    this.sql.exec('DELETE FROM visit_salt WHERE day<>?', day)
    let salt = this.sql.exec('SELECT salt FROM visit_salt WHERE day=?', day).toArray()[0]?.salt
    if (!salt) {
      salt = hex(crypto.getRandomValues(new Uint8Array(16)))
      this.sql.exec('INSERT INTO visit_salt (day,salt) VALUES (?,?)', day, salt)
      const cutoff = dayBefore(day, KEEP_DAYS)
      this.sql.exec('DELETE FROM visit_days WHERE day<?', cutoff)
      this.sql.exec('DELETE FROM visit_counts WHERE day<?', cutoff)
    }
    const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + ip + '|' + ua))).slice(0, 24)
    const fresh = !this.sql.exec('SELECT 1 FROM visit_seen WHERE day=? AND hash=?', day, hash).toArray().length
    if (fresh) this.sql.exec('INSERT INTO visit_seen (day,hash) VALUES (?,?)', day, hash)
    this.sql.exec(
      'INSERT INTO visit_days (day,views,visitors) VALUES (?,1,?) ON CONFLICT(day) DO UPDATE SET views=views+1, visitors=visitors+?',
      day, fresh ? 1 : 0, fresh ? 1 : 0,
    )
    const add = (kind, name) =>
      name &&
      this.sql.exec(
        'INSERT INTO visit_counts (day,kind,name,n) VALUES (?,?,?,1) ON CONFLICT(day,kind,name) DO UPDATE SET n=n+1',
        day, kind, String(name).slice(0, 120),
      )
    add('page', path)
    if (fresh) {
      // Where from and on what, counted once per visitor per day.
      const country = request.headers.get('X-PM-Country') || request.headers.get('CF-IPCountry') || ''
      add('country', /^[A-Z]{2}$/.test(country) && country !== 'XX' && country !== 'T1' ? country : 'Unknown')
      add('device', device(ua))
    }
    const from = source(request.headers.get('Referer') || '', url.hostname)
    if (from) add('referrer', from)
  }

  overview(days = 30, now = new Date()) {
    const span = [7, 30, 90, 365].includes(Number(days)) ? Number(days) : 30
    const day = today(now)
    const since = dayBefore(day, span - 1)
    const sum = (from, to = day) => {
      const r = this.sql
        .exec('SELECT COALESCE(SUM(views),0) AS views, COALESCE(SUM(visitors),0) AS visitors FROM visit_days WHERE day>=? AND day<=?', from, to)
        .one()
      return { views: Number(r.views), visitors: Number(r.visitors) }
    }
    const rows = this.sql.exec('SELECT day, views, visitors FROM visit_days WHERE day>=? ORDER BY day', since).toArray()
    const byDay = new Map(rows.map((r) => [r.day, r]))
    const series = []
    for (let i = span - 1; i >= 0; i--) {
      const d = dayBefore(day, i)
      series.push({ day: d, views: byDay.get(d)?.views ?? 0, visitors: byDay.get(d)?.visitors ?? 0 })
    }
    const top = {}
    for (const kind of KINDS)
      top[kind] = this.sql
        .exec('SELECT name, SUM(n) AS n FROM visit_counts WHERE kind=? AND day>=? GROUP BY name ORDER BY n DESC, name LIMIT 12', kind, since)
        .toArray()
        .map((r) => ({ name: r.name, n: Number(r.n) }))
    const first = this.sql.exec('SELECT MIN(day) AS d FROM visit_days').one().d
    return {
      days: span,
      today: sum(day),
      yesterday: sum(dayBefore(day, 1), dayBefore(day, 1)),
      period: sum(since),
      allTime: sum('0000-00-00'),
      since: first || null,
      series,
      top,
    }
  }
}
