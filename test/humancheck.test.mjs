import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { HumanCheck, leadingZeroBits } from '../online/humancheck.mjs'

function storage() {
  const db = new DatabaseSync(':memory:')
  return {
    exec(sql, ...params) {
      const statement = db.prepare(sql)
      const rows = /^\s*(SELECT|PRAGMA)/i.test(sql) ? statement.all(...params) : (statement.run(...params), [])
      return { toArray: () => rows, one: () => rows[0] }
    },
  }
}
const solve = async (ticket, bits) => {
  let nonce = 0
  while ((await leadingZeroBits(ticket + ':' + nonce)) < bits) nonce++
  return nonce
}

test('A real visitor passes once; fast, forged, unsolved or reused tickets fail', async () => {
  const sql = storage()
  const check = new HumanCheck(sql)
  const t0 = 1_800_000_000_000
  const { ticket, bits } = await check.issue(t0)
  assert.equal(bits, 14)
  const nonce = await solve(ticket, bits)
  await assert.rejects(check.verify(ticket, nonce, t0 + 1000), /take a moment/)
  await assert.rejects(check.verify(ticket, nonce, t0 + 7 * 3600 * 1000), /reload/)
  await assert.rejects(check.verify(ticket.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), nonce, t0 + 5000), /reload/)
  const [time, id, sig] = ticket.split('.')
  await assert.rejects(check.verify([(t0 - 9000).toString(36), id, sig].join('.'), nonce, t0 + 5000), /reload/)
  let wrong = nonce + 1
  while ((await leadingZeroBits(ticket + ':' + wrong)) >= bits) wrong++
  await assert.rejects(check.verify(ticket, wrong, t0 + 5000), /reload/)
  await assert.rejects(check.verify(undefined, undefined, t0 + 5000), /reload/)
  const used = await check.verify(ticket, nonce, t0 + 5000)
  // Not used up until the booking is saved, so a typo can be fixed and sent again.
  const again = await check.verify(ticket, nonce, t0 + 6000)
  again()
  await assert.rejects(check.verify(ticket, nonce, t0 + 7000), /reload/)
  used()
  // The signing secret is kept and reused.
  assert.equal(sql.exec("SELECT COUNT(*) AS n FROM site_secrets").one().n, 1)
  const other = new HumanCheck(sql)
  const t2 = await other.issue(t0)
  await other.verify(t2.ticket, await solve(t2.ticket, t2.bits), t0 + 4000)
  void time
})
