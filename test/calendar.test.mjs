import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarFile } from '../online/calendar.mjs'

const events = [
  { id: 'e1', date: '2027-01-09', start: 0, finish: 1440, title: 'Unavailable' },
  { id: 'e2', date: '2027-02-01', start: 0, finish: 1440, title: 'Family trip; India, Salem', until: '2027-02-10' },
  { id: 'e3', date: '2027-01-12', start: 1020, finish: 1140, title: 'Dentist' },
]
const bookings = [
  { id: 'b1', ref: 'PM-ABC123', status: 'confirmed', date: '2027-01-16', start: 600, minutes: 120, name: 'Meena Raj', email: 'm@example.com', phone: '860 555 0199', type: 'Portraits', place: 'Elizabeth Park, Hartford', notes: 'Family of four\nBring props' },
  { id: 'b2', ref: 'PM-DEF456', status: 'pending', date: '2027-01-23', start: 1320, minutes: 180, name: 'Arun Kumar', email: 'a@example.com', phone: '1', type: 'Wedding', place: '', notes: '' },
  { id: 'b3', ref: 'PM-000000', status: 'declined', date: '2027-01-24', start: 600, minutes: 60, name: 'X', email: 'x@example.com', phone: '1', type: 'Portraits', place: '', notes: '' },
]
const ics = calendarFile({ events, bookings, now: Date.UTC(2026, 11, 19) })
const unfolded = ics.replace(/\r\n /g, '')

test('The calendar file is valid iCalendar text', () => {
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'))
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
  assert.ok(!/[^\r]\n/.test(ics), 'every line ends with CRLF')
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, 'line too long: ' + line)
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 5) // 3 blocks + 2 bookings, not the declined one
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:America\/New_York/)
})

test('Whole days, several days and timed blocks', () => {
  assert.match(unfolded, /UID:block-e1@pmsenthilphotography\.com\r\nDTSTAMP:20261219T000000Z\r\nDTSTART;VALUE=DATE:20270109\r\nDTEND;VALUE=DATE:20270110/)
  assert.match(unfolded, /DTSTART;VALUE=DATE:20270201\r\nDTEND;VALUE=DATE:20270211\r\nSUMMARY:Family trip\\; India\\, Salem/)
  assert.match(unfolded, /DTSTART;TZID=America\/New_York:20270112T170000\r\nDTEND;TZID=America\/New_York:20270112T190000\r\nSUMMARY:Dentist/)
})

test('Bookings show customer, place and status; late sessions run past midnight', () => {
  assert.match(unfolded, /SUMMARY:Portraits: Meena Raj \(PM-ABC123\)\r\nLOCATION:Elizabeth Park\\, Hartford/)
  assert.match(unfolded, /Notes: Family of four\\nBring props/)
  assert.match(unfolded, /STATUS:CONFIRMED/)
  assert.match(unfolded, /SUMMARY:Request: Wedding: Arun Kumar \(PM-DEF456\)/)
  assert.match(unfolded, /DTSTART;TZID=America\/New_York:20270123T220000\r\nDTEND;TZID=America\/New_York:20270124T010000/)
  assert.match(unfolded, /STATUS:TENTATIVE/)
  assert.ok(!unfolded.includes('PM-000000'))
})
