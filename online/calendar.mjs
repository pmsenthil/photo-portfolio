// A private calendar link (iCalendar .ics) the photographer can subscribe to in Google Calendar,
// Apple Calendar or Outlook. It lists his own blocked times ("My events") and booking requests and
// confirmed bookings, in Connecticut time. Google reads it on its own schedule (usually within a day).
//
// The link holds a long random code kept in the Durable Object (table site_secrets); anyone with the
// link can read the calendar, so Studio offers "Make a new link" to cancel an old one.

const TZ = 'America/New_York'
const DAY = 86400000

const escape = (v) =>
  String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1')

// Lines longer than 75 bytes are folded (RFC 5545), without splitting a character.
function fold(line) {
  const out = []
  let current = '',
    size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current)
      current = ''
      size = 0
    }
    current += ch
    size += n
  }
  out.push(current)
  return out.join('\r\n ')
}

const dateOnly = (d) => d.replace(/-/g, '')
const nextDay = (d) => new Date(Date.parse(d + 'T12:00:00Z') + DAY).toISOString().slice(0, 10)
// A Connecticut date + minutes after midnight, as local time. 1440 means midnight at the end of the day.
function local(date, minutes) {
  let d = date
  let m = minutes
  while (m >= 1440) {
    d = nextDay(d)
    m -= 1440
  }
  return dateOnly(d) + 'T' + String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0') + '00'
}
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

// The New York time zone rules (US daylight time since 2007), so every calendar app shows the right hour.
const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:' + TZ,
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0400',
  'TZNAME:EDT',
  'DTSTART:20070311T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0400',
  'TZOFFSETTO:-0500',
  'TZNAME:EST',
  'DTSTART:20071104T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
]

/**
 * events: rows from the busy table ({ id, date, start, finish, title, until? })
 * bookings: rows from the bookings table, with ref
 */
export function calendarFile({ events = [], bookings = [], now = Date.now(), site = 'pmsenthilphotography.com' }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PM Senthil Photography//Studio//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:PM Senthil Photography',
    'X-WR-CALDESC:Blocked times and bookings from Studio',
    'X-WR-TIMEZONE:' + TZ,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...VTIMEZONE,
  ]
  const add = (uid, fields) => lines.push('BEGIN:VEVENT', 'UID:' + uid + '@' + site, 'DTSTAMP:' + stamp(now), ...fields, 'END:VEVENT')
  for (const e of events) {
    const allDay = e.start === 0 && e.finish === 1440
    if (allDay || e.until)
      add('block-' + e.id, [
        'DTSTART;VALUE=DATE:' + dateOnly(e.date),
        'DTEND;VALUE=DATE:' + dateOnly(nextDay(e.until && e.until > e.date ? e.until : e.date)),
        'SUMMARY:' + escape(e.title || 'Unavailable'),
        'DESCRIPTION:' + escape('Blocked in Studio. Customers cannot book these days.'),
        'TRANSP:OPAQUE',
      ])
    else
      add('block-' + e.id, [
        'DTSTART;TZID=' + TZ + ':' + local(e.date, e.start),
        'DTEND;TZID=' + TZ + ':' + local(e.date, e.finish),
        'SUMMARY:' + escape(e.title || 'Unavailable'),
        'DESCRIPTION:' + escape('Blocked in Studio. Customers cannot book this time.'),
        'TRANSP:OPAQUE',
      ])
  }
  for (const b of bookings) {
    if (b.status !== 'confirmed' && b.status !== 'pending') continue
    const label = b.status === 'pending' ? 'Request: ' : ''
    add('booking-' + b.id, [
      'DTSTART;TZID=' + TZ + ':' + local(b.date, b.start),
      'DTEND;TZID=' + TZ + ':' + local(b.date, b.start + b.minutes),
      'SUMMARY:' + escape(label + b.type + ': ' + b.name + ' (' + b.ref + ')'),
      ...(b.place ? ['LOCATION:' + escape(b.place)] : []),
      'DESCRIPTION:' +
        escape(
          [
            b.status === 'pending' ? 'Waiting for your answer in Studio → Bookings.' : 'Confirmed booking.',
            'Phone: ' + b.phone,
            'Email: ' + b.email,
            b.notes ? 'Notes: ' + b.notes : '',
          ]
            .filter(Boolean)
            .join('\n'),
        ),
      'STATUS:' + (b.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED'),
      'TRANSP:OPAQUE',
    ])
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
