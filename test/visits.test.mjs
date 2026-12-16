import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Visits, device, source } from '../online/visits.mjs'

function storage() {
  const db = new DatabaseSync(':memory:')
  return {
    db,
    exec(sql, ...params) {
      const statement = db.prepare(sql)
      const rows = /^\s*(SELECT|PRAGMA)/i.test(sql) ? statement.all(...params) : (statement.run(...params), [])
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  }
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/140 Safari/537.36'
const visit = (path, { ua = MAC, ip = '203.0.113.5', referer = '', country = 'US' } = {}) =>
  new Request('https://pmsenthilphotography.com' + path, {
    headers: { 'User-Agent': ua, 'CF-Connecting-IP': ip, 'X-PM-Country': country, ...(referer && { Referer: referer }) },
  })

test('Counts views and once-a-day visitors, with pages, countries, sources and devices', async () => {
  const sql = storage()
  const v = new Visits(sql)
  const day1 = new Date('2026-12-15T15:00:00Z')
  await v.record(visit('/', { referer: 'https://www.google.com/' }), '/', day1)
  await v.record(visit('/gallery/', { referer: 'https://pmsenthilphotography.com/' }), '/gallery/', day1)
  await v.record(visit('/', { ua: IPHONE, ip: '198.51.100.7', country: 'IN', referer: 'https://l.instagram.com/' }), '/', day1)
  const o = v.overview(7, day1)
  assert.deepEqual(o.today, { views: 3, visitors: 2 })
  assert.deepEqual(o.top.page, [{ name: '/', n: 2 }, { name: '/gallery/', n: 1 }])
  assert.deepEqual(o.top.country.map((r) => r.name).sort(), ['IN', 'US'])
  assert.deepEqual(o.top.referrer.map((r) => r.name).sort(), ['Google', 'Instagram'])
  assert.deepEqual(o.top.device.map((r) => r.name).sort(), ['Computer', 'Phone'])
  assert.equal(o.series.length, 7)
  assert.equal(o.since, '2026-12-15')

  // Next day the same person counts as a visitor again, and no IP or old hashes are kept.
  const day2 = new Date('2026-12-16T15:00:00Z')
  await v.record(visit('/'), '/', day2)
  const o2 = v.overview(7, day2)
  assert.deepEqual(o2.today, { views: 1, visitors: 1 })
  assert.deepEqual(o2.yesterday, { views: 3, visitors: 2 })
  assert.deepEqual(o2.allTime, { views: 4, visitors: 3 })
  const seen = sql.exec('SELECT * FROM visit_seen').toArray()
  assert.equal(seen.length, 1)
  assert.ok(seen.every((r) => !JSON.stringify(r).includes('203.0.113')))
  assert.equal(sql.exec('SELECT COUNT(*) AS n FROM visit_salt').one().n, 1)
})

test('Robots, link previews and prefetches are not counted', () => {
  const v = new Visits(storage())
  assert.equal(v.countable(visit('/', { ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' })), false)
  assert.equal(v.countable(visit('/', { ua: 'facebookexternalhit/1.1' })), false)
  assert.equal(v.countable(visit('/', { ua: '' })), false)
  assert.equal(v.countable(new Request('https://x.test/', { headers: { 'User-Agent': MAC, 'Sec-Purpose': 'prefetch' } })), false)
  assert.equal(v.countable(new Request('https://x.test/', { method: 'HEAD', headers: { 'User-Agent': MAC } })), false)
  assert.equal(v.countable(visit('/')), true)
})

test('Devices and sources are named plainly', () => {
  assert.equal(device(IPHONE), 'Phone')
  assert.equal(device(MAC), 'Computer')
  assert.equal(device('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'Tablet')
  assert.equal(source('', 'pmsenthilphotography.com'), 'Direct or bookmark')
  assert.equal(source('https://www.pmsenthilphotography.com/places/', 'pmsenthilphotography.com'), null)
  assert.equal(source('https://m.facebook.com/', 'pmsenthilphotography.com'), 'Facebook')
  assert.equal(source('https://www.example.org/blog', 'pmsenthilphotography.com'), 'example.org')
})
