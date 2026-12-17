// Booking emails, sent automatically through Resend (resend.com, free up to 100 a day).
//
// Turned on by the Cloudflare secret RESEND_API_KEY (set in the Cloudflare dashboard,
// never in this public repository). Without it nothing is sent and Studio's manual
// reply buttons are the way to answer. Messages come from bookings@pmsenthilphotography.com
// and replies go to the email address in the photographer's profile.
//
// Never log customer details: only whether a message was sent.

const SITE = 'https://pmsenthilphotography.com'

export const clock = (m) => {
  const h = Math.floor(m / 60) % 24
  return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (h < 12 ? ' AM' : ' PM')
}
export const longDate = (d) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
const session = (b) =>
  longDate(b.date) + ', ' + clock(b.start) + ' – ' + clock(b.start + b.minutes) + (b.place ? ' at ' + b.place : '')
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Google Calendar link for a confirmed session (times are Connecticut local).
function calendarLink(b) {
  const stamp = (m) => b.date.replace(/-/g, '') + 'T' + String(Math.floor(m / 60) % 24).padStart(2, '0') + String(m % 60).padStart(2, '0') + '00'
  const end = b.start + b.minutes >= 1440 ? 1439 : b.start + b.minutes
  return (
    'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    '&text=' + encodeURIComponent(b.type + ' session with PM Senthil Photography') +
    '&dates=' + stamp(b.start) + '/' + stamp(end) +
    '&ctz=America/New_York' +
    (b.place ? '&location=' + encodeURIComponent(b.place) : '') +
    '&details=' + encodeURIComponent('Reference ' + b.ref)
  )
}

/**
 * The words of each email. kind: received | confirmed | declined | cancelled | owner.
 * Returns { subject, paragraphs, link? }.
 */
export function bookingMessage(kind, b, { otherDates = [], owner = 'PM Senthil' } = {}) {
  const first = String(b.name).split(' ')[0]
  const what = String(b.type).toLowerCase()
  const sign = [owner, 'PM Senthil Photography']
  if (kind === 'received')
    return {
      subject: 'We received your ' + what + ' booking request (' + b.ref + ')',
      paragraphs: [
        'Hi ' + first + ',',
        'Thank you for your booking request for ' + session(b) + '. I am reviewing it and will confirm shortly.',
        'Your reference is ' + b.ref + '. If you have any questions, just reply to this email.',
        ...sign,
      ],
    }
  if (kind === 'confirmed')
    return {
      subject: 'Your ' + what + ' booking is confirmed (' + b.ref + ')',
      paragraphs: [
        'Hi ' + first + ',',
        'Thank you for booking with PM Senthil Photography. Your ' + what + ' session is confirmed for ' + session(b) + '.',
        'Your reference is ' + b.ref + '. If anything changes, just reply to this email.',
        'I look forward to working with you.',
        ...sign,
      ],
      link: { href: calendarLink(b), label: 'Add to Google Calendar' },
    }
  if (kind === 'declined')
    return {
      subject: 'About your ' + what + ' booking request (' + b.ref + ')',
      paragraphs: [
        'Hi ' + first + ',',
        'Thank you for thinking of PM Senthil Photography. Unfortunately I am not available for ' + session(b) + '.',
        otherDates.length
          ? 'I do have these dates open: ' + otherDates.map(longDate).join('; ') + '. Would one of them work? You can also choose a time on the website.'
          : 'Please feel free to choose another time on the website.',
        ...sign,
      ],
      link: { href: SITE + '/book/', label: 'Choose another time' },
    }
  if (kind === 'cancelled')
    return {
      subject: 'Your ' + what + ' booking has been cancelled (' + b.ref + ')',
      paragraphs: [
        'Hi ' + first + ',',
        'I am sorry, but I need to cancel your ' + what + ' session on ' + session(b) + '. Please reply so we can find another time, or choose one on the website.',
        ...sign,
      ],
      link: { href: SITE + '/book/', label: 'Choose another time' },
    }
  // A note to the photographer about a new request.
  return {
    subject: 'New booking request: ' + b.type + ', ' + longDate(b.date) + ' (' + b.ref + ')',
    paragraphs: [
      b.name + ' asked to book a ' + what + ' session for ' + session(b) + '.',
      [
        'Email: ' + b.email,
        'Phone: ' + b.phone,
        b.guests ? 'Guests: ' + b.guests : '',
        b.heard ? 'Heard via: ' + b.heard : '',
        b.contact ? 'Prefers: ' + ({ email: 'email', call: 'a phone call', text: 'a text message' }[b.contact] || b.contact) : '',
      ]
        .filter(Boolean)
        .join('\n'),
      b.notes ? 'Notes: ' + b.notes : '',
      'Open Studio → Bookings to accept or decline. Accepting sends the confirmation automatically.',
    ].filter(Boolean),
    link: { href: SITE + '/studio/', label: 'Open Studio' },
  }
}

export function render(message) {
  const text =
    message.paragraphs.join('\n\n') + (message.link ? '\n\n' + message.link.label + ': ' + message.link.href : '') + '\n'
  const html =
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f9f6ed;color:#0c0d0d;font-family:Georgia,serif;font-size:16px;line-height:1.6">' +
    '<div style="max-width:560px;margin:0 auto">' +
    '<p style="margin:0 0 24px;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#555">PM Senthil Photography</p>' +
    message.paragraphs.map((p) => '<p style="margin:0 0 16px">' + escape(p).replace(/\n/g, '<br>') + '</p>').join('') +
    (message.link
      ? '<p style="margin:24px 0"><a href="' + escape(message.link.href) + '" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#6cb2f0;color:#0c0d0d;text-decoration:none;font-family:Arial,sans-serif;font-size:15px">' +
        escape(message.link.label) + '</a></p>'
      : '') +
    '<p style="margin:32px 0 0;font-size:13px;color:#777"><a href="' + SITE + '" style="color:#777">pmsenthilphotography.com</a></p>' +
    '</div></body></html>'
  return { text, html }
}

export class Mailer {
  constructor(env = {}) {
    this.key = env.RESEND_API_KEY || ''
    this.from = env.MAIL_FROM || 'PM Senthil Photography <bookings@pmsenthilphotography.com>'
    this.url = env.RESEND_URL || 'https://api.resend.com/emails' // tests point this at a local stand-in
  }
  get ready() {
    return !!this.key
  }
  /** Sends one email. Resolves true when Resend accepted it, false otherwise (never throws). */
  async send({ to, replyTo, message }) {
    if (!this.ready || !to) return false
    const { text, html } = render(message)
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: this.from,
          to: [to],
          ...(replyTo && { reply_to: replyTo }),
          subject: message.subject,
          text,
          html,
        }),
        signal: AbortSignal.timeout(10000),
      })
      return response.ok
    } catch {
      return false
    }
  }
}
