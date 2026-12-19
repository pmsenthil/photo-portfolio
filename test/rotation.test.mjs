import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverIndex, coverOf, connecticutDay, ROTATION_START } from '../src/lib/rotation.mjs'

// Noon in Connecticut on a given date.
const at = (date) => new Date(date + 'T17:00:00Z')

test('Today keeps the current cover; each later day moves to the next photo', () => {
  assert.equal(coverIndex(5, undefined, at(ROTATION_START)), 0)
  assert.equal(coverIndex(5, undefined, at('2026-12-16')), 1)
  assert.equal(coverIndex(5, undefined, at('2026-12-19')), 4)
  assert.equal(coverIndex(5, undefined, at('2026-12-20')), 0) // back to the first after the last
})

test('30 photos: one per day for 30 days, then the first again', () => {
  const seen = []
  for (let i = 0; i < 30; i++) {
    const d = new Date(Date.parse('2026-12-15T17:00:00Z') + i * 86400000)
    seen.push(coverIndex(30, undefined, d))
  }
  assert.deepEqual(seen, [...Array(30).keys()])
  assert.equal(coverIndex(30, undefined, at('2027-01-14')), 0) // day 31
})

test('A one-photo album always shows that photo', () => {
  for (const d of ['2026-12-15', '2027-03-01', '2030-07-04']) assert.equal(coverIndex(1, undefined, at(d)), 0)
  assert.equal(coverOf({ photos: [] }), undefined)
})

test('The day changes at midnight Connecticut time, not UTC', () => {
  // 11:30 PM on Dec 15 in Connecticut is already Dec 16 in UTC.
  assert.equal(connecticutDay(new Date('2026-12-16T04:30:00Z')), '2026-12-15')
  assert.equal(coverIndex(3, undefined, new Date('2026-12-16T04:30:00Z')), 0)
  assert.equal(coverIndex(3, undefined, new Date('2026-12-16T05:30:00Z')), 1)
  // Summer time is handled too.
  assert.equal(connecticutDay(new Date('2027-07-01T03:30:00Z')), '2027-06-30')
})

test('Choosing a cover in Studio shows it from that day, then rotation continues', () => {
  const album = { coverDay: '2027-02-10', photos: ['a', 'b', 'c'] }
  assert.equal(coverOf(album, at('2027-02-10')), 'a')
  assert.equal(coverOf(album, at('2027-02-11')), 'b')
  assert.equal(coverOf(album, at('2027-02-13')), 'a')
  assert.equal(coverOf({ coverDay: 'not a date', photos: ['a', 'b'] }, at(ROTATION_START)), 'a')
})

test('A new album starts its cover rotation with its first photo on the day it is created', async () => {
  const { applyChange } = await import('../online/library.mjs')
  const snapshot = { library: { profile: {}, albums: [] } }
  const key = applyChange(snapshot, { action: 'create', title: 'Sports', description: '' })
  const album = snapshot.library.albums.find((a) => a.key === key)
  const today = connecticutDay(new Date())
  assert.equal(album.coverDay, today)
  album.photos.push({ id: 'p1' }, { id: 'p2' }, { id: 'p3' })
  assert.equal(coverOf(album, new Date()).id, 'p1')
  assert.equal(coverOf(album, new Date(Date.now() + 86400000)).id, 'p2')
})
