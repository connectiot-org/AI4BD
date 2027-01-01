// Synthetic pilot-scale measurement for the research lab. Local only: it refuses
// anything except the local test database and never contacts a hosted service.
//
//   node tools/pg/start.mjs 5433
//   AI4BD_TEST_PG=1 DATABASE_URL=postgres://test@127.0.0.1:5433/postgres \
//     node scripts/lab-scale.mjs [students=250]
//
// Creates synthetic accounts and records, then measures sign-in, the student
// dashboard and the administrator pages with sequential and concurrent
// requests. The numbers describe this machine and this database only; they are
// not a claim about production capacity.
import { createServer } from 'node:http'
import { isolatedDatabase, resetDatabase } from '../tests/helpers/database.mjs'
const url = isolatedDatabase()
if (!url) {
  console.error('Set AI4BD_TEST_PG=1 with the local test database. Nothing was changed.')
  process.exit(1)
}
await resetDatabase(url)
Object.assign(process.env, { NODE_ENV: 'test', AI4BD_HOSTED: '', VERCEL: '', DATABASE_URL: url, ADMIN_EMAIL: 'scale-admin@example.test', AI4BD_SITE_URL: 'https://example.test', MAIL_FROM: '', RESEND_API_KEY: '', VERCEL_ENV: '' })
const count = Math.min(2000, Math.max(10, Number(process.argv[2]) || 250))
// The application modules read the environment when they load, so they are imported after it is set.
const { write, close, hash, token } = await import('../src/db.mjs')
const { provisionStudent } = await import('../src/lab-auth.mjs')
const { encode } = await import('../src/identity.mjs')
const { weekEnding, shiftDays } = await import('../src/lab-data.mjs')
const { codeAt, decodeSecret, currentStep } = await import('../src/totp.mjs')
const { default: handler } = await import('../src/server.mjs')
const server = createServer(handler)
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = 'http://127.0.0.1:' + server.address().port
const password = 'Scale measurement passphrase 2027'
const week = weekEnding(Date.now())
const started = Date.now()
const admin = 'scale-admin@example.test'
await write(async (db) => {
  const now = Date.now()
  await db.set('account', hash(admin), { createdAt: now, verifiedAt: now }, admin)
  await db.set('credential', hash(admin), await encode(password), admin)
})
const now = Date.now()
for (let batch = 0; batch < count; batch += 50) {
  await write(async (db) => {
    for (let i = batch; i < Math.min(batch + 50, count); i++) {
      const address = 'scale-' + i + '@example.test'
      await provisionStudent(db, { email: address, name: 'Synthetic Student ' + i, studentId: 'SCALE-' + String(i).padStart(4, '0'), team: 'Team ' + (i % 10), supervisor: 'Dr. ' + (i % 5), duration: '6 months' }, admin)
      // A known password replaces the temporary one so the measurement can sign in.
      await db.set('credential', hash(address), await encode(password), address)
      await db.set('account', hash(address), { ...(await db.get('account', hash(address))), mustChangePassword: false }, address)
      const project = 'PRJ-SCALE-' + Math.floor(i / 25)
      const existing = await db.get('labProject', project)
      await db.set('labProject', project, { id: project, title: 'Synthetic project ' + project, problem: 'Synthetic', objectives: 'Synthetic', description: '', methodology: '', deliverables: '', supervisor: 'Dr. 1', start: '', deadline: '', repo: '', status: 'Active', createdAt: now, createdBy: admin, updatedAt: now, milestones: [], members: [...(existing?.members || []), address] }, '')
      await db.set('labMember', hash(project + '|' + address), { project }, address)
      for (let t = 0; t < 4; t++) {
        const id = 'TSK-' + token(6).toUpperCase()
        await db.set('labTask', id, { id, title: 'Synthetic task ' + t, description: '', priority: 'Medium', status: t ? 'In Progress' : 'To Do', progress: t * 20, deadline: week, start: week, deliverables: '', repo: '', feedback: '', history: [], createdAt: now, updatedAt: now, student: address }, address)
      }
      for (let w = 0; w < 8; w++) {
        const ending = shiftDays(week, -7 * w)
        await db.set('labReport', hash(address + '|' + ending), { id: hash(address + '|' + ending), week: ending, status: w ? 'Approved' : 'Submitted', activities: 'Synthetic', history: [], updatedAt: now }, address)
      }
    }
  })
}
const seedSeconds = (Date.now() - started) / 1000
const get = async (path, cookie = '') => {
  const t = performance.now()
  const res = await fetch(base + path, { headers: { cookie } })
  await res.arrayBuffer()
  return { ms: performance.now() - t, status: res.status }
}
const post = async (body, cookie = '') => {
  const t = performance.now()
  const res = await fetch(base + '/actions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AI4BD': '1', cookie, origin: base }, body: JSON.stringify(body) })
  const data = await res.json()
  return { ms: performance.now() - t, status: res.status, sid: res.headers.get('set-cookie')?.split(';')[0], data }
}
const stats = (values) => {
  const s = [...values].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  return { n: s.length, p50: Math.round(q(0.5)), p95: Math.round(q(0.95)), max: Math.round(s.at(-1)) }
}
const results = { students: count, tasks: count * 4, reports: count * 8, projects: Math.ceil(count / 25), seedSeconds: Math.round(seedSeconds) }
// Sign-in: one attempt per synthetic account (the per-account limit is ten per fifteen minutes).
const signIns = []
for (let i = 0; i < 10; i++) {
  const r = await post({ action: 'password', identifier: 'scale-' + i + '@example.test', password })
  if (r.status !== 200) throw new Error('Sign-in failed: ' + JSON.stringify(r.data))
  signIns.push(r.ms)
}
results.signInMs = stats(signIns)
const student = (await post({ action: 'password', identifier: 'scale-0@example.test', password })).sid
// The administrator completes the mandatory second factor so the session is unrestricted.
const adminPending = await post({ action: 'password', identifier: admin, password })
const setup = await post({ action: 'lab.mfaSetup' }, adminPending.sid)
await post({ action: 'lab.mfaConfirm', code: codeAt(decodeSecret(setup.data.secret), currentStep()) }, adminPending.sid)
const adminCookie = adminPending.sid
results.dashboardSequentialMs = stats(await Promise.all([1, 2, 3, 4, 5].map(() => get('/dashboard', student))).then(async (first) => [...first.map((r) => r.ms), ...(await Promise.all([1, 2, 3, 4, 5].map(() => get('/dashboard', student)))).map((r) => r.ms)]))
results.tasksSequentialMs = stats((await Promise.all([1, 2, 3, 4, 5].map(() => get('/lab/tasks', student)))).map((r) => r.ms))
results.adminStudentsMs = stats((await Promise.all([1, 2, 3].map(() => get('/admin?tab=students', adminCookie)))).map((r) => { if (r.status !== 200) throw new Error('Administrator students page: ' + r.status); return r.ms }))
results.adminOverviewMs = stats((await Promise.all([1, 2, 3].map(() => get('/admin', adminCookie)))).map((r) => { if (r.status !== 200) throw new Error('Administrator overview: ' + r.status); return r.ms }))
// Concurrency: ten signed-in students request their dashboard at the same time.
const concurrent = []
const clients = await Promise.all(Array.from({ length: 10 }, (_, i) => post({ action: 'password', identifier: 'scale-' + (10 + i) + '@example.test', password }).then((r) => r.sid)))
const wall = performance.now()
await Promise.all(clients.map(async (cookie) => {
  for (let i = 0; i < 20; i++) concurrent.push(await get('/dashboard', cookie))
}))
const seconds = (performance.now() - wall) / 1000
results.dashboardConcurrent = { ...stats(concurrent.map((r) => r.ms)), requests: concurrent.length, seconds: Math.round(seconds * 10) / 10, perSecond: Math.round(concurrent.length / seconds), errors: concurrent.filter((r) => r.status !== 200).length }
console.log(JSON.stringify(results, null, 2))
server.close()
await close()
