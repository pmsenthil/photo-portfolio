// Booking page: month calendar of open dates, start times, and the request form.
// Availability comes from /book/api/availability; times are Connecticut time.
const ZONE = 'America/New_York'
const fmtTime = (m) => {
  const h = Math.floor(m / 60) % 24,
    min = m % 60
  return (h % 12 || 12) + ':' + String(min).padStart(2, '0') + (h < 12 ? ' AM' : ' PM')
}
const asDate = (d) => new Date(d + 'T12:00:00Z')
const fmtDay = (d, opts = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) =>
  asDate(d).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' })
const monthOf = (d) => d.slice(0, 7)
const shiftMonth = (m, n) => {
  const [y, mo] = m.split('-').map(Number)
  const t = new Date(Date.UTC(y, mo - 1 + n, 1))
  return t.toISOString().slice(0, 7)
}
const todayCT = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  )

// The UTC offset in Connecticut on a given date, e.g. -300 in winter, -240 in summer.
function offset(date) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(date + 'T12:00:00Z'))
    .find((p) => p.type === 'timeZoneName').value // "GMT-5"
  const [, sign, h, m] = /GMT([+-])(\d+)(?::(\d+))?/.exec(name) || [0, '-', '5', '0']
  return (sign === '-' ? -1 : 1) * (Number(h) * 60 + Number(m || 0))
}
const utc = (date, minutes) => {
  const t = new Date(Date.parse(date + 'T00:00:00Z') + (minutes - offset(date)) * 60000)
  return t.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}
// "Add to calendar" links for the requested time, marked as awaiting confirmation.
function addToCalendar(date, start, hours, type, place, ref) {
  const begin = utc(date, start),
    end = utc(date, start + hours * 60)
  const title = type + ' photography with PM Senthil (requested)'
  const details =
    'Booking request ' + ref + ', awaiting confirmation. https://pmsenthilphotography.com/contact/'
  const gcal = new URL('https://calendar.google.com/calendar/render')
  gcal.search = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: begin + '/' + end, details, location: place || '' })
  document.querySelector('[data-gcal]').href = gcal.href
  const esc = (v) => String(v).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n')
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PM Senthil Photography//Booking//EN',
    'BEGIN:VEVENT',
    'UID:' + ref + '@pmsenthilphotography.com',
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''),
    'DTSTART:' + begin,
    'DTEND:' + end,
    'SUMMARY:' + esc(title),
    'DESCRIPTION:' + esc(details),
    place ? 'LOCATION:' + esc(place) : '',
    'STATUS:TENTATIVE',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n')
  document.querySelector('[data-ics]').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }))
}

export function booking() {
  const root = document.querySelector('[data-booking]')
  if (!root) return
  const $ = (s) => root.querySelector(s)
  const daysEl = $('[data-days]'),
    timesEl = $('[data-times]'),
    hoursSel = $('[data-hours]'),
    hoursWrap = $('[data-hours-wrap]'),
    form = $('[data-form]'),
    error = $('[data-error]'),
    submit = $('[data-submit]'),
    chosen = $('[data-chosen]')
  const first = monthOf(todayCT())
  let month = first,
    data = null,
    date = null,
    slot = null,
    typesFilled = false,
    loading = 0

  const say = (msg) => (error.textContent = msg || '')
  function updateChosen() {
    if (!date || !slot) {
      chosen.hidden = true
      return
    }
    const hours = Number(hoursSel.value)
    chosen.hidden = false
    chosen.textContent =
      fmtDay(date) + ' · ' + fmtTime(slot[0]) + ' – ' + fmtTime(slot[0] + hours * 60) + ' (' + hours + (hours === 1 ? ' hour)' : ' hours)')
  }
  function chooseSlot(s, button) {
    slot = s
    timesEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === button)))
    hoursSel.replaceChildren()
    for (let h = data.minHours; h <= s[1]; h++) {
      const o = new Option(h + (h === 1 ? ' hour' : ' hours') + ' (until ' + fmtTime(s[0] + h * 60) + ')', h)
      hoursSel.append(o)
    }
    hoursSel.value = String(Math.min(Math.max(2, data.minHours), s[1]))
    hoursWrap.hidden = false
    updateChosen()
    say('')
  }
  function chooseDate(d) {
    date = d
    slot = null
    hoursWrap.hidden = true
    daysEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.date === d)))
    const slots = data.days[d] || []
    $('[data-time-hint]').textContent = fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' }) + ' · choose a start time'
    timesEl.replaceChildren(
      ...slots.map((s) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.setAttribute('role', 'radio')
        b.setAttribute('aria-checked', 'false')
        b.textContent = fmtTime(s[0])
        b.onclick = () => chooseSlot(s, b)
        return b
      }),
    )
    updateChosen()
    // On phones, bring the times into view after picking a date.
    if (matchMedia('(max-width: 900px)').matches) $('.booking-time').scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  function drawMonth() {
    const [y, m] = month.split('-').map(Number)
    $('[data-month-label]').textContent = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    })
    root.querySelector('[data-month="-1"]').disabled = month <= first
    root.querySelector('[data-month="1"]').disabled = !!data && month >= monthOf(data.latest)
    const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const cells = []
    for (let i = 0; i < lead; i++) cells.push(document.createElement('span'))
    for (let day = 1; day <= count; day++) {
      const d = month + '-' + String(day).padStart(2, '0')
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = day
      b.dataset.date = d
      const open = !!data?.days[d]
      b.disabled = !open
      b.setAttribute('aria-label', fmtDay(d) + (open ? ', open' : ', not available'))
      b.setAttribute('aria-selected', String(d === date))
      if (open) b.onclick = () => chooseDate(d)
      cells.push(b)
    }
    daysEl.replaceChildren(...cells)
  }
  async function load(target, jump = false) {
    const ticket = ++loading
    month = target
    daysEl.setAttribute('aria-busy', 'true')
    try {
      const response = await fetch('/book/api/availability?month=' + target, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw Error(result.error)
      if (ticket !== loading) return
      data = result
      if (!typesFilled) {
        const select = $('[data-types]')
        for (const t of data.types) select.append(new Option(t, t))
        for (const h of data.heard || []) $('[data-heard]').append(new Option(h, h))
        typesFilled = true
      }
      if (!data.open) {
        $('[data-time-hint]').textContent = 'Online booking is paused right now. Please email to ask about dates.'
      }
      // If this month has no open dates yet, move on to the first month that does.
      if (jump && !Object.keys(data.days).length && target < monthOf(data.latest) && target < shiftMonth(first, 3))
        return load(shiftMonth(target, 1), true)
      drawMonth()
    } catch (err) {
      if (ticket !== loading) return
      $('[data-time-hint]').textContent =
        'Online booking is temporarily unavailable. Please try again soon or email instead.'
    } finally {
      if (ticket === loading) daysEl.removeAttribute('aria-busy')
    }
  }
  root.querySelectorAll('[data-month]').forEach((b) => {
    b.onclick = () => load(shiftMonth(month, Number(b.dataset.month)))
  })
  hoursSel.onchange = updateChosen

  // The invisible person check: get a signed ticket and solve its small puzzle in the background
  // while the visitor chooses a date and fills in the form.
  let proof = null
  async function zeroBits(text) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
    let bits = 0
    for (const byte of d) {
      if (byte === 0) {
        bits += 8
        continue
      }
      bits += Math.clz32(byte) - 24
      break
    }
    return bits
  }
  function newProof() {
    proof = (async () => {
      const response = await fetch('/book/api/ticket', { cache: 'no-store' })
      if (!response.ok) throw Error('ticket')
      const { ticket, bits } = await response.json()
      let nonce = 0
      while ((await zeroBits(ticket + ':' + nonce)) < bits) nonce++
      return { ticket, nonce }
    })()
    proof.catch(() => {})
  }
  newProof()

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    say('')
    if (!date || !slot) {
      say('Please choose a date and start time first.')
      $('.booking-calendar').scrollIntoView({ behavior: 'smooth' })
      return
    }
    if (!form.reportValidity()) return
    const fields = Object.fromEntries(new FormData(form))
    submit.disabled = true
    submit.textContent = 'Sending…'
    try {
      let check
      try {
        check = await proof
      } catch {
        newProof()
        check = await proof
      }
      const response = await fetch('/book/api/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, date, start: slot[0], hours: Number(hoursSel.value), ...check }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        // A stale or used ticket: fetch a fresh one so the next try works without reloading.
        if (/reload the page/.test(result.error || '')) {
          newProof()
          say('Please press Request booking again.')
          return
        }
        say(result.error || 'Your request could not be sent. Please try again.')
        if (response.status === 409) {
          date = slot = null
          hoursWrap.hidden = true
          timesEl.replaceChildren()
          updateChosen()
          load(month)
        }
        return
      }
      const hours = Number(hoursSel.value)
      $('[data-done-ref]').textContent = result.booking.ref
      addToCalendar(date, slot[0], hours, fields.type, fields.place, result.booking.ref)
      $('[data-done-name]').textContent = fields.name.split(' ')[0] + '.'
      $('[data-done-summary]').textContent =
        'Your request for ' + fields.type.toLowerCase() + ' photography on ' + fmtDay(date) + ', ' + fmtTime(slot[0]) + ' – ' + fmtTime(slot[0] + hours * 60) + ', has been sent.'
      $('.booking-steps').hidden = true
      const done = $('[data-done]')
      done.hidden = false
      done.focus()
      done.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } catch {
      say('Your request could not be sent. Check your connection and try again.')
    } finally {
      submit.disabled = false
      submit.textContent = 'Request booking'
    }
  })
  load(first, true)
}
