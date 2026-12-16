import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Geocoder, placeKey, placeQuery } from '../online/geocode.mjs'

function storage() {
  const db = new DatabaseSync(':memory:')
  return {
    exec(sql, ...params) {
      const statement = db.prepare(sql)
      const rows = /^\s*(SELECT|PRAGMA)/i.test(sql) ? statement.all(...params) : (statement.run(...params), [])
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  }
}

test('Searches name the country for US states and keep other countries as given', () => {
  assert.equal(placeQuery('Avon', 'Connecticut'), 'Avon, Connecticut, United States')
  assert.equal(placeQuery('Death Valley', 'California'), 'Death Valley, California, United States')
  assert.equal(placeQuery('Chennai', 'India'), 'Chennai, India')
  assert.equal(placeQuery('', 'New York'), 'New York, United States')
  assert.equal(placeKey(' Avon ', 'Connecticut'), 'avon|connecticut')
})

test('Each place is looked up once, remembered, and failures retried later', async () => {
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const q = new URL(url).searchParams.get('q')
    calls.push([q, init.headers['User-Agent']])
    const body = q.startsWith('Avon') ? [{ lat: '41.8098765', lon: '-72.8304321' }] : []
    return new Response(JSON.stringify(body))
  }
  try {
    const g = new Geocoder(storage(), { GEOCODE_URL: 'https://example.test/search' })
    const photos = [
      { place: 'Avon', region: 'Connecticut' },
      { place: 'Avon', region: 'Connecticut' },
      { place: 'Nowhere', region: 'Connecticut' },
    ]
    let { known, missing } = g.positions(photos)
    assert.deepEqual(known, {})
    assert.equal(missing.length, 2, 'two different places')
    await g.lookup(missing)
    assert.equal(calls.length, 2)
    assert.match(calls[0][1], /PMSenthilPhotography/)
    ;({ known, missing } = g.positions(photos))
    assert.deepEqual(known, { 'avon|connecticut': [-72.83, 41.81] }) // rounded to town level
    assert.equal(missing.length, 0, 'a place that was not found waits a week before trying again')
    ;({ missing } = g.positions(photos, Date.now() + 8 * 86400000))
    assert.deepEqual(missing.map((m) => m.key), ['nowhere|connecticut'])
  } finally {
    globalThis.fetch = realFetch
  }
})

test('A failed connection is not remembered, so it is tried again next time', async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => {
    throw Error('offline')
  }
  try {
    const g = new Geocoder(storage())
    const photos = [{ place: 'Avon', region: 'Connecticut' }]
    await g.lookup(g.positions(photos).missing)
    assert.equal(g.positions(photos).missing.length, 1)
  } finally {
    globalThis.fetch = realFetch
  }
})

test('An older places table gains the search-text column, and old misses are retried', () => {
  const db = storage()
  db.exec('CREATE TABLE places (key TEXT PRIMARY KEY, lng REAL, lat REAL, found INTEGER NOT NULL, checked INTEGER NOT NULL)')
  db.exec('INSERT INTO places VALUES (?,?,?,?,?)', 'oslo, norway|norway', null, null, 0, Date.now())
  db.exec('INSERT INTO places VALUES (?,?,?,?,?)', 'avon|connecticut', -72.83, 41.81, 1, Date.now())
  const g = new Geocoder(db)
  new Geocoder(db) // safe to repeat
  const { known, missing } = g.positions([{ place: 'Oslo, Norway', region: 'Norway' }, { place: 'Avon', region: 'Connecticut' }])
  assert.deepEqual(known, { 'avon|connecticut': [-72.83, 41.81] })
  assert.deepEqual(missing.map((m) => m.query), ['Oslo, Norway'])
})
