// Booking requests, the photographer's own events and weekly hours.
// Everything lives in the same Durable Object as the photo library, in its own
// tables, so bookings never touch photos, drafts or publications. Times are
// Connecticut local time (America/New_York): a date string plus minutes after
// midnight. Bookings go live immediately; there is no draft step.
import { reject } from './library.mjs'

export const ZONE = 'America/New_York'
const DAY = 1440
const STEP = 30 // start times every 30 minutes
export const HEARD = ['Instagram', 'Facebook', 'Google search', 'Friend or family', 'Returning client', 'Other']
export const CONTACT = { email: 'Email', call: 'Phone call', text: 'Text message' }
// A short reference customers can quote, e.g. PM-3F9A2C.
export const reference = (id) => 'PM-' + String(id).replace(/-/g, '').slice(0, 6).toUpperCase()

export const defaultSettings = () => ({
  open: true,
  // Sunday = 0. Each day is [opening minute, closing minute] or null.
  week: [
    [9 * 60, 21 * 60],
    [17 * 60, 21 * 60],
    [17 * 60, 21 * 60],
    [17 * 60, 21 * 60],
    [17 * 60, 21 * 60],
    [17 * 60, 21 * 60],
    [9 * 60, 22 * 60],
  ],
  notice: 2, // days of notice before the earliest bookable date
  horizon: 365, // how far ahead people can book, in days
  buffer: 60, // minutes kept free between commitments for travel
  minHours: 1,
  maxHours: 12,
  expireDays: 5, // unanswered requests stop holding their time after this many days (0 = never)
  emails: true, // send booking emails automatically (when Resend is connected)
  types: [
    'Wedding',
    'Engagement',
    'Portraits',
    'Newborn & kids',
    'Graduation',
    'Birthday or family celebration',
    'Cultural event',
    'Live event',
    'Other',
  ],
})

const text = (value, max, required, label) => {
  const v = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  if (required && !v) reject('Please add ' + label + '.')
  if (v.length > max) reject('Please shorten ' + label + '.')
  return v
}
const note = (value, max) => {
  const v = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : ''
  if (v.length > max) reject('Please shorten your notes to ' + max + ' characters.')
  return v
}
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'))
const weekday = (d) => new Date(d + 'T12:00:00Z').getUTCDay()
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const minute = (v) => (Number.isInteger(v) && v >= 0 && v <= DAY ? v : null)

// Today's date in Connecticut, whatever time zone the server runs in.
export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function cleanSettings(input) {
  const base = defaultSettings()
  if (!input || typeof input !== 'object') reject('Check your booking settings.')
  if (!Array.isArray(input.week) || input.week.length !== 7) reject('Check your weekly hours.')
  const week = input.week.map((day) => {
    if (day === null) return null
    const [from, to] = Array.isArray(day) ? day.map(minute) : []
    if (from === null || to === null || from === undefined || to === undefined || to - from < 60)
      reject('Each open day needs at least one hour between opening and closing.')
    return [from, to]
  })
  const whole = (v, lo, hi, label) => {
    if (!Number.isInteger(v) || v < lo || v > hi) reject('Check ' + label + '.')
    return v
  }
  const types = Array.isArray(input.types)
    ? [...new Set(input.types.map((t) => text(t, 60, false, 'event types')).filter(Boolean))]
    : base.types
  if (!types.length || types.length > 30) reject('Add between 1 and 30 event types.')
  const minHours = whole(input.minHours ?? base.minHours, 1, 12, 'the shortest booking')
  const maxHours = whole(input.maxHours ?? base.maxHours, minHours, 16, 'the longest booking')
  return {
    open: input.open !== false,
    week,
    notice: whole(input.notice ?? base.notice, 0, 60, 'the notice period'),
    horizon: whole(input.horizon ?? base.horizon, 14, 730, 'how far ahead people can book'),
    buffer: whole(input.buffer ?? base.buffer, 0, 240, 'the travel time between bookings'),
    minHours,
    maxHours,
    expireDays: whole(input.expireDays ?? base.expireDays, 0, 30, 'how long requests are held'),
    emails: input.emails !== false,
    types,
  }
}

export class Bookings {
  constructor(sql) {
    this.sql = sql
    this.recent = new Map() // ip → request times, to slow down spam
    sql.exec('CREATE TABLE IF NOT EXISTS booking_settings (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
    sql.exec(
      `CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY, created INTEGER NOT NULL, status TEXT NOT NULL,
        date TEXT NOT NULL, start INTEGER NOT NULL, minutes INTEGER NOT NULL,
        name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
        type TEXT NOT NULL, place TEXT NOT NULL, notes TEXT NOT NULL)`,
    )
    sql.exec('CREATE INDEX IF NOT EXISTS bookings_date ON bookings(date)')
    sql.exec(
      `CREATE TABLE IF NOT EXISTS busy (
        id TEXT PRIMARY KEY, date TEXT NOT NULL, start INTEGER NOT NULL, finish INTEGER NOT NULL,
        title TEXT NOT NULL)`,
    )
    sql.exec('CREATE INDEX IF NOT EXISTS busy_date ON busy(date)')
    // Columns added after the first release (Dec 2026). Adding is safe; old rows get NULL.
    const add = (table, column, type) => {
      const have = sql.exec('PRAGMA table_info(' + table + ')').toArray().map((c) => c.name)
      if (have.includes(column)) return
      try {
        sql.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + type)
      } catch (err) {
        if (!/duplicate column/i.test(String(err?.message))) throw err
      }
    }
    add('bookings', 'guests', 'INTEGER')
    add('bookings', 'heard', 'TEXT')
    add('bookings', 'contact', 'TEXT')
    add('busy', 'until', 'TEXT') // last day of a multi-day block
    add('bookings', 'mailed', 'TEXT') // which automatic emails went out: {"confirmed":"sent",...}
  }
  // Blocks and bookings for the private calendar link (recent and upcoming only).
  calendarRows(now = new Date()) {
    const since = new Date(now.getTime() - 60 * 86400000).toISOString().slice(0, 10)
    return {
      events: this.sql
        .exec('SELECT * FROM busy WHERE date >= ? OR until >= ? ORDER BY date, start', since, since)
        .toArray()
        .map((e) => ({ ...e })),
      bookings: this.sql
        .exec("SELECT * FROM bookings WHERE date >= ? AND status IN ('pending','confirmed') ORDER BY date, start", since)
        .toArray()
        .map((b) => ({ ...b, ref: reference(b.id) })),
    }
  }
  // Every booking record, for Studio's backup download.
  export() {
    return {
      settings: this.settings(),
      bookings: this.sql.exec('SELECT * FROM bookings ORDER BY date, start').toArray().map((b) => ({ ...b })),
      events: this.sql.exec('SELECT * FROM busy ORDER BY date, start').toArray().map((b) => ({ ...b })),
    }
  }
  // One booking with its reference, for emails.
  get(id) {
    const b = this.sql.exec('SELECT * FROM bookings WHERE id=?', String(id)).toArray()[0]
    return b ? { ...b, ref: reference(b.id), hours: b.minutes / 60, contact: b.contact || 'email' } : null
  }
  // Remember whether an automatic email was sent (only the outcome, never the message).
  markMail(id, kind, ok) {
    const b = this.sql.exec('SELECT mailed FROM bookings WHERE id=?', String(id)).toArray()[0]
    if (!b) return
    let mailed = {}
    try {
      mailed = JSON.parse(b.mailed || '{}') || {}
    } catch {}
    mailed[kind] = ok ? 'sent' : 'failed'
    this.sql.exec('UPDATE bookings SET mailed=? WHERE id=?', JSON.stringify(mailed), String(id))
  }
  // Up to three other open dates on or after a booking's date, for a polite decline.
  otherDates(b, now = new Date()) {
    const found = []
    let month = (b.date > today(now) ? b.date : today(now)).slice(0, 7)
    for (let i = 0; i < 3 && found.length < 3; i++) {
      for (const [d, slots] of Object.entries(this.availability(month, now).days))
        if (d > b.date && found.length < 3 && slots.some(([, h]) => h >= b.minutes / 60)) found.push(d)
      const [y, m] = month.split('-').map(Number)
      month = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7)
    }
    return found
  }
  // Requests nobody answered in time stop holding the calendar.
  expire(now = new Date()) {
    const days = this.settings().expireDays
    if (days > 0)
      this.sql.exec(
        "UPDATE bookings SET status='expired' WHERE status='pending' AND created < ?",
        now.getTime() - days * 86400000,
      )
  }
  settings() {
    const row = this.sql.exec('SELECT content FROM booking_settings WHERE id=1').toArray()[0]
    return row ? { ...defaultSettings(), ...JSON.parse(row.content) } : defaultSettings()
  }
  saveSettings(input) {
    const clean = cleanSettings(input)
    this.sql.exec('INSERT OR REPLACE INTO booking_settings (id,content) VALUES (1,?)', JSON.stringify(clean))
    return clean
  }
  // Blocked time on each date between two dates, including travel buffers.
  blocks(from, to, buffer, except) {
    const out = new Map()
    const add = (date, a, b) => {
      if (!out.has(date)) out.set(date, [])
      out.get(date).push([a, b])
    }
    for (const r of this.sql.exec(
      `SELECT id,date,start,minutes FROM bookings WHERE status IN ('pending','confirmed') AND date BETWEEN ? AND ?`,
      addDays(from, -1),
      to,
    ))
      if (r.id !== except) {
        const end = r.start + r.minutes + buffer
        add(r.date, r.start - buffer, end)
        if (end > DAY) add(addDays(r.date, 1), 0, end - DAY) // late events spill past midnight
      }
    for (const e of this.sql.exec(
      'SELECT date,until,start,finish FROM busy WHERE date <= ? AND COALESCE(until,date) >= ?',
      to,
      from,
    )) {
      if (e.until && e.until > e.date) {
        // A date range is blocked all day, every day.
        for (let d = e.date < from ? from : e.date; d <= e.until && d <= to; d = addDays(d, 1)) add(d, 0, DAY)
      } else
        add(e.date, e.start === 0 && e.finish === DAY ? 0 : e.start - buffer, e.finish === DAY ? DAY : e.finish + buffer)
    }
    return out
  }
  // Open start times for every date in a month, with the longest booking each allows.
  availability(month, now = new Date()) {
    if (!/^\d{4}-\d{2}$/.test(month)) reject('Choose a month.')
    this.expire(now)
    const s = this.settings()
    const first = month + '-01'
    const last = addDays(addDays(first, 32).slice(0, 8) + '01', -1)
    const earliest = addDays(today(now), s.notice)
    const latest = addDays(today(now), s.horizon)
    const blocked = this.blocks(first, last, s.buffer)
    const days = {}
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const hours = s.week[weekday(d)]
      if (!s.open || !hours || d < earliest || d > latest) continue
      const [open, close] = hours
      const busy = blocked.get(d) || []
      const slots = []
      for (let start = Math.ceil(open / STEP) * STEP; start + s.minHours * 60 <= close; start += STEP) {
        // Stop at the next commitment or closing time, whichever comes first.
        let end = close
        let clash = false
        for (const [a, b] of busy) {
          if (start >= a && start < b) clash = true
          else if (a > start) end = Math.min(end, a)
        }
        const max = Math.min(s.maxHours, Math.floor((end - start) / 60))
        if (!clash && max >= s.minHours) slots.push([start, max])
      }
      if (slots.length) days[d] = slots
    }
    return { month, days, types: s.types, heard: HEARD, minHours: s.minHours, open: s.open, earliest, latest }
  }
  // A customer's request. Checked again here so two people can't take the same time.
  request(data, ip, now = new Date()) {
    if (data.website) reject('Please try again.') // hidden field that only bots fill in
    const stamp = now.getTime()
    const mine = (this.recent.get(ip) || []).filter((t) => stamp - t < 3600000)
    const all = [...this.recent.values()].flat().filter((t) => stamp - t < 3600000)
    if (mine.length >= 5 || all.length >= 60)
      reject('Too many booking requests right now. Please try again later or email instead.', 429)
    const name = text(data.name, 100, true, 'your name')
    const email = text(data.email, 160, true, 'your email')
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)) reject('Please check your email address.')
    const phone = text(data.phone, 30, true, 'your phone number')
    if (!/^\+?[\d\s().-]{7,30}$/.test(phone) || phone.replace(/\D/g, '').length < 7)
      reject('Please check your phone number.')
    const s = this.settings()
    const type = text(data.type, 60, true, 'the type of event')
    if (!s.types.includes(type)) reject('Please choose a type of event.')
    const place = text(data.place, 160, false, 'the location')
    const notes = note(data.notes, 2000)
    let guests = null
    if (data.guests !== undefined && data.guests !== null && data.guests !== '') {
      guests = Number(data.guests)
      if (!Number.isInteger(guests) || guests < 1 || guests > 5000) reject('Please check the number of guests.')
    }
    const heard = text(data.heard, 40, false, 'how you heard about us')
    if (heard && !HEARD.includes(heard)) reject('Please choose how you heard about us.')
    const contact = data.contact === undefined || data.contact === '' ? 'email' : data.contact
    if (!CONTACT[contact]) reject('Please choose how you would like to be contacted.')
    if (!isDate(data.date)) reject('Please choose a date.')
    const hours = Number(data.hours)
    const slot = (this.availability(data.date.slice(0, 7), now).days[data.date] || []).find(
      ([start]) => start === data.start,
    )
    if (!slot)
      reject('That time was just taken or is no longer available. Please choose another time.', 409)
    if (!Number.isInteger(hours) || hours < s.minHours || hours > slot[1])
      reject('Please choose how many hours you need.')
    const id = crypto.randomUUID()
    this.sql.exec(
      'INSERT INTO bookings (id,created,status,date,start,minutes,name,email,phone,type,place,notes,guests,heard,contact) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, stamp, 'pending', data.date, data.start, hours * 60, name, email, phone, type, place, notes, guests, heard, contact,
    )
    mine.push(stamp)
    if (this.recent.size > 2000) this.recent.delete(this.recent.keys().next().value)
    this.recent.set(ip, mine)
    return { id, ref: reference(id), date: data.date, start: data.start, hours, type }
  }
  // Everything Studio shows: requests, upcoming bookings, events and settings.
  overview(now = new Date()) {
    this.expire(now)
    const from = addDays(today(now), -90) // the Studio calendar shows the last three months too
    const bookings = this.sql
      .exec(
        `SELECT * FROM bookings WHERE status IN ('pending','expired') OR date >= ? ORDER BY date, start LIMIT 1000`,
        from,
      )
      .toArray()
      .map((b) => {
        let mailed = {}
        try {
          mailed = JSON.parse(b.mailed || '{}') || {}
        } catch {}
        return { ...b, ref: reference(b.id), hours: b.minutes / 60, contact: b.contact || 'email', mailed }
      })
    const events = this.sql
      .exec('SELECT * FROM busy WHERE COALESCE(until,date) >= ? ORDER BY date, start LIMIT 1000', from)
      .toArray()
    return {
      today: today(now),
      settings: this.settings(),
      bookings,
      events,
      pending: bookings.filter((b) => b.status === 'pending').length,
    }
  }
  change(data, now = new Date()) {
    this.expire(now)
    const kind = data.kind
    if (kind === 'settings') this.saveSettings(data.settings)
    else if (kind === 'event') {
      if (!isDate(data.date) || data.date < addDays(today(now), -1)) reject('Choose a date for the event.')
      const title = text(data.title, 100, true, 'a short title')
      let until = null
      if (data.until) {
        if (!isDate(data.until) || data.until < data.date) reject('The last day must be on or after the first day.')
        if (data.until > addDays(data.date, 366)) reject('Block at most one year at a time.')
        if (data.until > data.date) until = data.until
      }
      const allDay = data.allDay === true || !!until
      const start = allDay ? 0 : minute(data.start)
      const finish = allDay ? DAY : minute(data.finish)
      if (start === null || finish === null || finish <= start) reject('Check the event times.')
      this.sql.exec(
        'INSERT INTO busy (id,date,start,finish,title,until) VALUES (?,?,?,?,?,?)',
        crypto.randomUUID(), data.date, start, finish, title, until,
      )
    } else if (kind === 'remove-event') {
      this.sql.exec('DELETE FROM busy WHERE id=?', String(data.id))
    } else if (kind === 'decide') {
      const next = { accept: 'confirmed', decline: 'declined', cancel: 'cancelled' }[data.decision]
      if (!next) reject('Choose accept or decline.')
      const b = this.sql.exec('SELECT * FROM bookings WHERE id=?', String(data.id)).toArray()[0]
      if (!b) reject('That booking no longer exists.', 404)
      if (next === 'confirmed' && !['pending', 'expired'].includes(b.status))
        reject('Only new or expired requests can be accepted.')
      if (next === 'confirmed') {
        // Warn if something else now overlaps (for example an event added later).
        const clash = (this.blocks(b.date, b.date, 0, b.id).get(b.date) || []).some(
          ([a, z]) => b.start < z && b.start + b.minutes > a,
        )
        if (clash && data.force !== true)
          reject('This overlaps another booking or event. Check your calendar before accepting.', 409)
      }
      this.sql.exec('UPDATE bookings SET status=? WHERE id=?', next, b.id)
    } else if (kind === 'delete') {
      this.sql.exec('DELETE FROM bookings WHERE id=?', String(data.id))
    } else reject('Unknown booking change.')
    return this.overview(now)
  }
}
