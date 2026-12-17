import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mailer, bookingMessage, render } from '../online/mail.mjs'

const b = {
  id: 'x', ref: 'PM-ABC123', name: 'Priya Raman', email: 'priya@example.com', phone: '860 555 0142',
  type: 'Portraits', date: '2027-01-09', start: 600, minutes: 120, place: 'Elizabeth Park', notes: 'Family <of four>',
  guests: 4, heard: 'Instagram', contact: 'email',
}

test('Each booking email has the right words', () => {
  assert.match(bookingMessage('received', b).subject, /received your portraits booking request \(PM-ABC123\)/)
  const confirmed = bookingMessage('confirmed', b)
  assert.match(confirmed.subject, /confirmed/)
  assert.ok(confirmed.paragraphs.some((p) => p.includes('Saturday, January 9, 2027, 10:00 AM – 12:00 PM at Elizabeth Park')))
  assert.match(confirmed.link.href, /calendar\.google\.com.*20270109T100000\/20270109T120000/)
  const declined = bookingMessage('declined', b, { otherDates: ['2027-01-16', '2027-01-17'] })
  assert.ok(declined.paragraphs.some((p) => p.includes('Saturday, January 16, 2027; Sunday, January 17, 2027')))
  assert.match(bookingMessage('cancelled', b).subject, /cancelled/)
  const owner = bookingMessage('owner', b)
  assert.match(owner.subject, /^New booking request: Portraits/)
  assert.ok(owner.paragraphs.join(' ').includes('860 555 0142'))
})

test('Customer text is escaped in the HTML email', () => {
  const { html, text } = render(bookingMessage('owner', b))
  assert.ok(html.includes('Family &lt;of four&gt;'))
  assert.ok(!html.includes('<of four>'))
  assert.ok(text.includes('Family <of four>'))
})

test('Sending goes to Resend only when a key is set, and never throws', async () => {
  assert.equal(new Mailer({}).ready, false)
  assert.equal(await new Mailer({}).send({ to: 'a@b.co', message: bookingMessage('received', b) }), false)
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response('{"id":"1"}', { status: 200 })
  }
  try {
    const m = new Mailer({ RESEND_API_KEY: 're_test' })
    assert.equal(await m.send({ to: 'priya@example.com', replyTo: 'me@example.com', message: bookingMessage('confirmed', b) }), true)
    const sent = JSON.parse(calls[0].init.body)
    assert.equal(calls[0].url, 'https://api.resend.com/emails')
    assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test')
    assert.deepEqual(sent.to, ['priya@example.com'])
    assert.equal(sent.reply_to, 'me@example.com')
    assert.match(sent.from, /bookings@pmsenthilphotography\.com/)
    globalThis.fetch = async () => new Response('bad', { status: 422 })
    assert.equal(await m.send({ to: 'priya@example.com', message: bookingMessage('confirmed', b) }), false)
    globalThis.fetch = async () => {
      throw new Error('network down')
    }
    assert.equal(await m.send({ to: 'priya@example.com', message: bookingMessage('confirmed', b) }), false)
  } finally {
    globalThis.fetch = real
  }
})
