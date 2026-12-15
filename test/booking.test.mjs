import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Bookings, defaultSettings, cleanSettings, today } from '../online/booking.mjs'

// A stand-in for the Durable Object's SQL storage, backed by an in-memory database.
function storage() {
  const db = new DatabaseSync(':memory:')
  return {
    exec(sql, ...params) {
      const statement = db.prepare(sql)
      const rows = /^\s*(SELECT|WITH)/i.test(sql) ? statement.all(...params) : (statement.run(...params), [])
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  }
}
// 10:00 on Monday 1 June 2026 in Connecticut.
const now = new Date('2026-06-01T14:00:00Z')
const customer = {
  name: 'Asha Kumar',
  email: 'asha@example.com',
  phone: '(860) 555-0123',
  type: 'Portraits',
  place: 'West Hartford',
  notes: 'Family of four.',
}
const fresh = () => new Bookings(storage())

test('Connecticut date is used for "today"', () => {
  assert.equal(today(new Date('2026-06-02T03:30:00Z')), '2026-06-01') // 11:30 PM in CT
})

test('Open dates follow weekly hours and the notice period', () => {
  const b = fresh()
  const { days } = b.availability('2026-06', now)
  assert.ok(!days['2026-06-01'] && !days['2026-06-02'], 'needs two days notice')
  assert.ok(days['2026-06-06'], 'Saturday is open')
  // Saturday 9 AM to 10 PM: first start 9:00, a 12-hour booking fits from 9:00.
  assert.deepEqual(days['2026-06-06'][0], [540, 12])
  // A weekday evening (5–9 PM) allows up to 4 hours at 5 PM.
  assert.deepEqual(days['2026-06-03'][0], [1020, 4])
  assert.equal(days['2026-06-03'].at(-1)[0], 1200) // last 1-hour start is 8 PM
})

test('A request holds the time, with travel buffer, until declined', () => {
  const b = fresh()
  const made = b.request({ ...customer, date: '2026-06-06', start: 600, hours: 3 }, '1.1.1.1', now)
  assert.equal(made.hours, 3)
  let slots = b.availability('2026-06', now).days['2026-06-06'].map(([s]) => s)
  // 10:00–13:00 is held, plus an hour either side for travel.
  for (const t of [540, 570, 600, 720, 750, 780, 810]) assert.ok(!slots.includes(t), 'blocked ' + t)
  assert.ok(slots.includes(840))
  // The next start after the held time and travel buffer is 2 PM.
  assert.equal(b.availability('2026-06', now).days['2026-06-06'][0][0], 840)
  assert.throws(
    () => b.request({ ...customer, date: '2026-06-06', start: 600, hours: 1 }, '2.2.2.2', now),
    /no longer available/,
  )
  const overview = b.overview(now)
  assert.equal(overview.pending, 1)
  b.change({ kind: 'decide', id: made.id, decision: 'decline' }, now)
  slots = b.availability('2026-06', now).days['2026-06-06'].map(([s]) => s)
  assert.ok(slots.includes(600), 'declined time is open again')
})

test('Hours offered stop before the next commitment', () => {
  const b = fresh()
  b.change({ kind: 'event', date: '2026-06-06', title: 'Family lunch', start: 720, finish: 840 }, now)
  const slots = new Map(b.availability('2026-06', now).days['2026-06-06'])
  // From 9:00 there are two hours before the 11:00 travel buffer.
  assert.equal(slots.get(540), 2)
  assert.ok(!slots.has(660) && !slots.has(840))
  assert.equal(slots.get(900), 7) // 3 PM until 10 PM closing
  b.change({ kind: 'event', date: '2026-06-13', title: 'Away', allDay: true }, now)
  assert.ok(!b.availability('2026-06', now).days['2026-06-13'])
})

test('Requests check every field and reject bots and floods', () => {
  const b = fresh()
  const good = { ...customer, date: '2026-06-06', start: 900, hours: 2 }
  assert.throws(() => b.request({ ...good, email: 'not-an-email' }, 'a', now), /email/)
  assert.throws(() => b.request({ ...good, phone: '12' }, 'a', now), /phone/)
  assert.throws(() => b.request({ ...good, type: 'Space walk' }, 'a', now), /type of event/)
  assert.throws(() => b.request({ ...good, name: ' ' }, 'a', now), /your name/)
  assert.throws(() => b.request({ ...good, hours: 9 }, 'a', now), /how many hours/)
  assert.throws(() => b.request({ ...good, date: '2026-06-02' }, 'a', now), /no longer available/)
  assert.throws(() => b.request({ ...good, website: 'spam.example' }, 'a', now), /try again/)
  for (const date of ['2026-06-06', '2026-06-13', '2026-06-20', '2026-06-27', '2026-07-04'])
    b.request({ ...good, date }, 'flood', now)
  assert.throws(() => b.request({ ...good, date: '2026-07-11' }, 'flood', now), /Too many/)
})

test('Accepting warns about overlaps added after the request', () => {
  const b = fresh()
  const r = b.request({ ...customer, date: '2026-06-20', start: 600, hours: 2 }, 'x', now)
  b.change({ kind: 'event', date: '2026-06-20', title: 'Clash', start: 660, finish: 720 }, now)
  assert.throws(() => b.change({ kind: 'decide', id: r.id, decision: 'accept' }, now), /overlaps/)
  b.change({ kind: 'decide', id: r.id, decision: 'accept', force: true }, now)
  assert.equal(b.overview(now).bookings[0].status, 'confirmed')
  b.change({ kind: 'decide', id: r.id, decision: 'cancel' }, now)
  b.change({ kind: 'delete', id: r.id }, now)
  assert.equal(b.overview(now).bookings.length, 0)
})

test('Settings are validated and pausing closes every date', () => {
  const b = fresh()
  assert.throws(() => cleanSettings({ ...defaultSettings(), week: [[600, 620], null, null, null, null, null, null] }), /at least one hour/)
  assert.throws(() => cleanSettings({ ...defaultSettings(), maxHours: 40 }), /longest/)
  b.change({ kind: 'settings', settings: { ...defaultSettings(), open: false } }, now)
  assert.deepEqual(b.availability('2026-06', now).days, {})
  b.change({ kind: 'settings', settings: { ...defaultSettings(), week: [null, null, null, null, null, null, [600, 1080]], types: ['Weddings', 'Weddings', ' '] } }, now)
  const a = b.availability('2026-06', now)
  assert.deepEqual(a.types, ['Weddings'])
  assert.deepEqual(Object.keys(a.days), ['2026-06-06', '2026-06-13', '2026-06-20', '2026-06-27'])
})
