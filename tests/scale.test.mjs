import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedDatabase, resetDatabase } from './helpers/database.mjs'
import { enrolMfa } from './helpers/mfa.mjs'

// Database engineering checks for the paths that were profiled: counters that
// are written concurrently without the global lock, and capacity decisions
// that must consider every attendee rather than one member's records.
const env = process.env,
  folder = mkdtempSync(join(tmpdir(), 'ai4bd-scale-'))
const pg = isolatedDatabase()
if (pg) await resetDatabase(pg)
Object.assign(env, {
  NODE_ENV: 'test',
  AI4BD_HOSTED: '',
  VERCEL: '',
  DATABASE_URL: pg,
  DB_FILE: join(folder, 'test.db'),
  DEMO_DATA: 'true',
  RESEND_API_KEY: '',
  MAIL_FROM: '',
  ADMIN_EMAIL: 'ops-scale@example.test',
  AI4BD_SITE_URL: 'https://example.test',
  VERCEL_ENV: '',
})
const { default: handler } = await import('../src/server.mjs')
const { hash, write, database, close } = await import('../src/db.mjs')
const server = createServer(handler)
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
after(async () => {
  await new Promise((r) => server.close(r))
  await close()
  rmSync(folder, { recursive: true, force: true })
})
const post = async (body, cookie = '') => {
  const res = await fetch(base + '/actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-AI4BD': '1', cookie, origin: base },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let data = {}
  try { data = JSON.parse(text) } catch { /* non-JSON error */ }
  return { ...data, http: res.status, text, sid: res.headers.get('set-cookie')?.split(';')[0] }
}
async function login(email) {
  const password = 'Local fixture for ' + email
  await write((db) => db.set('account', hash(email), { verifiedAt: Date.now() }, email))
  const challenge = await post({ action: 'code', email, intent: 'recovery' })
  await post({ action: 'verify', email, challenge: challenge.challenge, code: challenge.devCode, newPassword: password, confirmPassword: password })
  const signedIn = await post({ action: 'password', identifier: email, password })
  if (email === env.ADMIN_EMAIL) await enrolMfa(post, signedIn.sid)
  return signedIn.sid
}
const db = (await database()).read
const ops = await login('ops-scale@example.test')
const users = []
for (let i = 0; i < 3; i++) users.push(await login(`scale-${i}@example.test`))

test('Concurrent page views are counted exactly once each, without the global write lock', async () => {
  const before = (await db.list('counts')).reduce((n, row) => n + (row.program_view || 0), 0)
  const views = 40
  const results = await Promise.all(
    Array.from({ length: views }, () => fetch(base + '/programs/ai-ml').then((r) => r.status)),
  )
  assert.ok(results.every((status) => status === 200), 'every view rendered')
  await new Promise((r) => setTimeout(r, 200))
  const after = (await db.list('counts')).reduce((n, row) => n + (row.program_view || 0), 0)
  assert.equal(after - before, views, 'no lost or double increments')
  // Counter rows keep the shape the reporting page reads.
  const today = await db.get('counts', new Date().toISOString().slice(0, 10))
  assert.equal(typeof today.program_view, 'number')
  const report = await (await fetch(base + '/admin?tab=reports', { headers: { cookie: ops } })).text()
  assert.match(report, /Programme views/)
})

test('Event capacity counts every attendee, across members, including simultaneous requests', async () => {
  const event = { action: 'content', type: 'events', slug: 'scale-meet', title: 'Capacity test', tag: 'Events', summary: 'A capacity check', body: 'Registration opens for the capacity check.', image: 'cohort', date: '2099-01-01', published: 'yes', capacity: 2 }
  const created = await post(event, ops)
  assert.equal(created.http, 200, created.text)
  const reserve = { action: 'rsvp', id: 'events/scale-meet' }
  const attempts = await Promise.all(users.map((u) => post(reserve, u)))
  assert.deepEqual(attempts.map((x) => x.http).sort(), [200, 200, 409], attempts.map((x) => x.text).join(' | '))
  assert.equal((await db.listBy('booking', 'event', 'events/scale-meet')).length, 2)
  // A member who already holds a place is not counted twice against the capacity.
  const holder = users[attempts.findIndex((x) => x.http === 200)]
  assert.equal((await post(reserve, holder)).http, 200)
  assert.equal((await db.listBy('booking', 'event', 'events/scale-meet')).length, 2)
  // Cancelling a place frees exactly one seat.
  assert.equal((await post({ ...reserve, cancel: 'yes' }, holder)).http, 200)
  assert.equal((await db.listBy('booking', 'event', 'events/scale-meet')).length, 1)
  const outsider = attempts.findIndex((x) => x.http === 409)
  assert.equal((await post(reserve, users[outsider])).http, 200)
})

test('The event page reports registration state from the scoped booking read', async () => {
  const attendees = (await db.listBy('booking', 'event', 'events/scale-meet')).map((b) => b.owner)
  assert.equal(attendees.length, 2)
  const cookieFor = (email) => users[Number(email.match(/\d+/)[0])]
  for (const email of attendees)
    assert.match(await (await fetch(base + '/events/scale-meet', { headers: { cookie: cookieFor(email) } })).text(), /confirmed place/)
  const anonymous = await (await fetch(base + '/events/scale-meet')).text()
  assert.doesNotMatch(anonymous, /confirmed place/)
  assert.match(anonymous, /events\/scale-meet|Project showcase|Capacity test/)
})
