// An invisible "are you a person?" check for the booking form. No outside service, no puzzles to click.
//
// 1. When the Book page opens, the browser asks for a ticket: a timestamp and random id, signed with a
//    secret only this website knows (kept in the Durable Object, never in the repository).
// 2. In the background the browser finds a number that makes SHA-256(ticket:number) start with
//    BITS zero bits (a small "proof of work", well under a second on a phone, but costly to repeat at scale).
// 3. The request must bring back that ticket and number. It is refused if the signature is wrong,
//    the ticket is used twice, it comes back faster than a person could fill in the form, or it is too old.
export const BITS = 14
const MIN_SECONDS = 3 // nobody fills in the booking form this fast
const MAX_AGE = 6 * 3600 * 1000 // a page left open for hours just fetches a new ticket

const enc = new TextEncoder()
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function leadingZeroBits(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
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

export class HumanCheck {
  constructor(sql) {
    this.sql = sql
    sql.exec('CREATE TABLE IF NOT EXISTS site_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL)')
    sql.exec('CREATE TABLE IF NOT EXISTS used_tickets (id TEXT PRIMARY KEY, at INTEGER NOT NULL)')
  }
  async key() {
    if (this._key) return this._key
    let secret = this.sql.exec("SELECT value FROM site_secrets WHERE name='booking-ticket'").toArray()[0]?.value
    if (!secret) {
      secret = hex(crypto.getRandomValues(new Uint8Array(32)))
      this.sql.exec("INSERT OR IGNORE INTO site_secrets (name, value) VALUES ('booking-ticket', ?)", secret)
      secret = this.sql.exec("SELECT value FROM site_secrets WHERE name='booking-ticket'").toArray()[0].value
    }
    this._key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    return this._key
  }
  async sign(body) {
    return b64(await crypto.subtle.sign('HMAC', await this.key(), enc.encode(body)))
  }
  /** A new ticket for the booking page. */
  async issue(now = Date.now()) {
    const body = now.toString(36) + '.' + hex(crypto.getRandomValues(new Uint8Array(12)))
    return { ticket: body + '.' + (await this.sign(body)), bits: BITS }
  }
  /**
   * Throws a friendly message if the request didn't come from a person using the booking page.
   * Returns a function that marks the ticket used; call it once the booking is saved, so a form
   * with a typo can be corrected and sent again.
   */
  async verify(ticket, nonce, now = Date.now()) {
    const fail = (message, status = 400) => {
      throw Object.assign(new Error(message), { status })
    }
    const reload = 'Please reload the page and try again.'
    if (typeof ticket !== 'string' || ticket.length > 200 || !/^\d{1,12}$/.test(String(nonce ?? ''))) fail(reload)
    const [time, id, signature] = ticket.split('.')
    if (!time || !id || !signature) fail(reload)
    const expected = await this.sign(time + '.' + id)
    // Compare in constant time.
    let diff = expected.length ^ signature.length
    for (let i = 0; i < Math.min(expected.length, signature.length); i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i)
    if (diff) fail(reload)
    const issued = parseInt(time, 36)
    if (!(now - issued >= MIN_SECONDS * 1000)) fail('Please take a moment to check your details, then send again.')
    if (now - issued > MAX_AGE) fail(reload)
    if ((await leadingZeroBits(ticket + ':' + nonce)) < BITS) fail(reload)
    this.sql.exec('DELETE FROM used_tickets WHERE at < ?', now - MAX_AGE)
    if (this.sql.exec('SELECT 1 FROM used_tickets WHERE id=?', id).toArray().length) fail(reload)
    return () => this.sql.exec('INSERT OR IGNORE INTO used_tickets (id, at) VALUES (?, ?)', id, now)
  }
}
