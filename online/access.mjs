import { reject } from './library.mjs'
import verifier from './verifier.json'

const sha = async (value) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
const hex = (data) => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('')
export const prod = 'https://pmsenthilphotography.com'
export const isLocal = (url) => url.hostname === '127.0.0.1' && url.protocol === 'http:'
const name = (url) => (isLocal(url) ? 'pmStudioLocal' : '__Host-pmStudio')
const cookie = (url, token, seconds) =>
  name(url) +
  '=' +
  token +
  '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
  seconds +
  (isLocal(url) ? '' : '; Secure')

export class Access {
  constructor(sql, env) {
    this.sql = sql
    this.env = env
    this.failed = new Map()
    sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expiry INTEGER NOT NULL)')
  }
  verifier(url) {
    // The test key is never accepted on a deployed host.
    if (isLocal(url) && this.env.STUDIO_TEST_SHA256) return this.env.STUDIO_TEST_SHA256
    if (url.origin === prod) return verifier.sha256
    reject('Use the Studio address on the portfolio domain.', 403)
  }
  async tokenId(url, token) {
    return hex(await sha(this.verifier(url) + '|' + token))
  }
  async login(request, url, input) {
    const expected = this.verifier(url)
    const ip = request.headers.get('CF-Connecting-IP') || 'local'
    const now = Date.now()
    const attempt = this.failed.get(ip)
    if (attempt?.until > now && attempt.count >= 8)
      reject('Too many attempts. Try again in five minutes.', 429)
    const key = typeof input.key === 'string' ? input.key.trim() : ''
    const actual = await sha(key)
    if (
      !/^[0-9a-f]{64}$/.test(expected) ||
      !crypto.subtle.timingSafeEqual(
        actual,
        Uint8Array.from(expected.match(/../g), (part) => parseInt(part, 16)),
      )
    ) {
      if (this.failed.size > 1024) this.failed.delete(this.failed.keys().next().value)
      this.failed.set(
        ip,
        attempt?.until > now
          ? { ...attempt, count: attempt.count + 1 }
          : { count: 1, until: now + 300000 },
      )
      reject('That Studio key did not match. Check it and try again.', 401)
    }
    this.failed.delete(ip)
    const lifetime = input.remember === true ? 30 * 86400 : 12 * 3600
    const token = hex(crypto.getRandomValues(new Uint8Array(32)))
    const id = await this.tokenId(url, token)
    this.sql.exec('DELETE FROM sessions WHERE expiry <= ?', now)
    this.sql.exec('INSERT INTO sessions (id,expiry) VALUES (?,?)', id, now + lifetime * 1000)
    return cookie(url, token, lifetime)
  }
  async session(request, url) {
    const entry = (request.headers.get('cookie') || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(name(url) + '='))
    if (!entry) return null
    const id = await this.tokenId(url, entry.split('=')[1])
    return this.sql.exec('SELECT 1 FROM sessions WHERE id=? AND expiry>?', id, Date.now()).toArray()
      .length
      ? id
      : null
  }
  logout(url, id) {
    if (id) this.sql.exec('DELETE FROM sessions WHERE id=?', id)
    return cookie(url, '', 0)
  }
}
