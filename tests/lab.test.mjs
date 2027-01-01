import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { isolatedDatabase, resetDatabase } from './helpers/database.mjs'
import { codeAt, decodeSecret, currentStep } from '../src/totp.mjs'

// Private research lab: invitation-only accounts, the administrator's mandatory
// password change and second factor, student isolation, the task, report,
// submission and project workflows, private files, suspension and pagination.
const env = process.env,
  folder = mkdtempSync(join(tmpdir(), 'ai4bd-lab-')),
  pg = isolatedDatabase()
if (pg) await resetDatabase(pg)
Object.assign(env, {
  NODE_ENV: 'test', AI4BD_HOSTED: '', VERCEL: '', DATABASE_URL: pg, DB_FILE: join(folder, 'test.db'),
  DEMO_DATA: 'true', RESEND_API_KEY: '', MAIL_FROM: '', ADMIN_EMAIL: 'admin-lab@example.test', AI4BD_SITE_URL: 'https://example.test', VERCEL_ENV: '',
})
const { default: handler } = await import('../src/server.mjs')
const { hash, write, database, close } = await import('../src/db.mjs')
const { weekEnding, dueMs, weekStart, csv } = await import('../src/lab-data.mjs')
const { reminders } = await import('../src/reminders.mjs')
const server = createServer(handler)
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
after(async () => { await new Promise((r) => server.close(r)); await close(); rmSync(folder, { recursive: true, force: true }) })
const get = async (path, cookie = '') => {
  const res = await fetch(base + path, { headers: { cookie }, redirect: 'manual' })
  return { status: res.status, html: await res.text(), location: res.headers.get('location'), type: res.headers.get('content-type') }
}
const post = async (body, cookie = '') => {
  const res = await fetch(base + '/actions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AI4BD': '1', cookie, origin: base }, body: JSON.stringify(body) })
  const text = await res.text()
  let data = {}
  try { data = JSON.parse(text) } catch { /* non-JSON error */ }
  return { ...data, http: res.status, text, sid: res.headers.get('set-cookie')?.split(';')[0] }
}
const upload = async (bytes, type, fields, cookie) => {
  const headers = { 'X-AI4BD': '1', 'Content-Type': type, 'X-File-Name': encodeURIComponent(fields.name || 'file') }
  for (const k of ['Purpose', 'Title', 'Category', 'Student']) if (fields[k.toLowerCase()]) headers['X-File-' + k] = encodeURIComponent(fields[k.toLowerCase()])
  const res = await fetch(base + '/files', { method: 'POST', headers: { ...headers, cookie, origin: base }, body: bytes })
  return { ...(await res.json().catch(() => ({}))), http: res.status }
}
const must = async (promise, label) => { const r = await promise; assert.equal(r.http, 200, label + ': ' + r.text); return r }
const refused = async (promise, status, label) => { const r = await promise; assert.equal(r.http, status, label + ': ' + r.text); return r }
const db = (await database()).read
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)])
const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')

// The administrator is provisioned by the script with a one-time password.
const provision = spawnSync(process.execPath, ['scripts/provision-admin.mjs'], { env: { ...env, DATABASE_URL: pg }, encoding: 'utf8' })
assert.equal(provision.status, 0, provision.stderr)
const temporary = provision.stdout.match(/One-time password \(shown once, not stored\): (\S+)/)?.[1]
assert.ok(temporary && temporary.length >= 19, 'script prints a one-time password once: ' + provision.stdout)
assert.equal(spawnSync(process.execPath, ['scripts/provision-admin.mjs'], { env: { ...env, DATABASE_URL: pg }, encoding: 'utf8' }).stdout.match(/already exists/)?.length, 1, 'a second run never resets the administrator')
const adminMail = 'admin-lab@example.test'
let admin = '', student = '', other = '', taskId = '', projectId = ''

test('Administrator: temporary password, mandatory change, restricted session and mandatory second factor', async () => {
  const credentials = await db.get('credential', hash(adminMail))
  assert.equal(credentials.digest.length, 128, 'only a scrypt hash is stored')
  assert.equal(JSON.stringify(credentials).includes(temporary), false)
  const first = await must(post({ action: 'password', identifier: adminMail, password: temporary }), 'first sign-in')
  assert.equal(first.path, '/admin')
  admin = first.sid
  const session = await db.get('session', hash(admin.split('=')[1]))
  assert.equal(session.mustChange, true)
  assert.equal(session.mfaRequired, true)
  // Every other page and action is blocked until the password is changed.
  assert.equal((await get('/admin', admin)).location, '/account/security?required=1')
  assert.equal((await get('/lab/tasks', admin)).location, '/account/security?required=1')
  await refused(post({ action: 'lab.student', email: 'x@example.test', name: 'X', studentId: 'X-1' }, admin), 403, 'provision before the password change')
  await refused(post({ action: 'changePassword', identifier: adminMail, password: temporary, newPassword: temporary, confirmPassword: temporary }, admin), 400, 'same password')
  const changed = await must(post({ action: 'changePassword', identifier: adminMail, password: temporary, newPassword: 'A long personal passphrase 2027', confirmPassword: 'A long personal passphrase 2027' }, admin), 'change')
  assert.equal(changed.sid, 'ai4bd=')
  assert.equal((await db.get('account', hash(adminMail))).mustChangePassword, undefined)
  // Second sign-in: password accepted, session restricted until the authenticator is enrolled.
  const second = await must(post({ action: 'password', identifier: adminMail, password: 'A long personal passphrase 2027' }), 'second sign-in')
  admin = second.sid
  assert.equal((await get('/admin', admin)).location, '/account/security?mfa=1')
  const security = await get('/account/security', admin)
  assert.match(security.html, /Multi-factor authentication \(required for administrators\)/)
  await refused(post({ action: 'lab.mfaConfirm', code: '123456' }, admin), 409, 'confirm before setup')
  const setup = await must(post({ action: 'lab.mfaSetup' }, admin), 'setup')
  assert.match(setup.secret, /^[A-Z2-7]{32}$/)
  assert.match(setup.uri, /^otpauth:\/\/totp\/AI4BD%3Aadmin-lab%40example\.test\?secret=/)
  await refused(post({ action: 'lab.mfaConfirm', code: '000000' }, admin), 401, 'wrong code')
  const code = codeAt(decodeSecret(setup.secret), currentStep())
  const confirmed = await must(post({ action: 'lab.mfaConfirm', code }, admin), 'confirm')
  assert.equal(confirmed.recoveryCodes.length, 8)
  assert.equal((await db.get('account', hash(adminMail))).mfa.enrolled, true)
  assert.equal((await db.get('account', hash(adminMail))).mfa.recovery.length, 8, 'recovery codes are stored hashed')
  assert.equal(JSON.stringify(await db.get('account', hash(adminMail))).includes(confirmed.recoveryCodes[0]), false)
  globalThis.recovery = confirmed.recoveryCodes
  assert.match((await get('/admin', admin)).html, /Administration/)
})
test('Administrator sign-in requires the second factor; codes cannot be replayed and recovery codes work once', async () => {
  await must(post({ action: 'logout' }, admin), 'logout')
  const pending = await must(post({ action: 'password', identifier: adminMail, password: 'A long personal passphrase 2027' }), 'password')
  assert.equal(pending.mfa, true)
  assert.equal(pending.path, '/login?mfa=1')
  const pendingSession = pending.sid
  assert.equal((await get('/admin', pendingSession)).location, '/login?mfa=1')
  await refused(post({ action: 'lab.settings', reportDay: '1', reportTime: '22:00' }, pendingSession), 403, 'no actions while pending')
  await refused(post({ action: 'mfa', code: '000000' }, pendingSession), 401, 'wrong code')
  // A code is only accepted from a step newer than the last one used, so the test waits for the next step.
  const freshCode = async () => {
    const account = await db.get('account', hash(adminMail))
    if (currentStep() <= account.mfa.usedStep) await new Promise((r) => setTimeout(r, 31000 - (Date.now() % 30000)))
    return codeAt(decodeSecret(account.mfa.secret), currentStep())
  }
  const signedIn = await must(post({ action: 'mfa', code: await freshCode() }, pendingSession), 'mfa')
  admin = signedIn.sid
  const account = await db.get('account', hash(adminMail))
  assert.equal(admin === pendingSession, false, 'the pending session is replaced')
  assert.match((await get('/admin', admin)).html, /Administration/)
  const used = (await db.get('account', hash(adminMail))).mfa.usedStep
  await refused(post({ action: 'mfa', code: codeAt(decodeSecret(account.mfa.secret), used) }, admin), 401, 'a used code cannot be replayed')
  await must(post({ action: 'logout' }, admin), 'logout')
  const again = await must(post({ action: 'password', identifier: adminMail, password: 'A long personal passphrase 2027' }), 'password')
  const viaRecovery = await must(post({ action: 'mfa', code: globalThis.recovery[0] }, again.sid), 'recovery code')
  assert.match((await get('/admin', viaRecovery.sid)).html, /Administration/)
  assert.equal((await db.get('account', hash(adminMail))).mfa.recovery.length, 7)
  await must(post({ action: 'logout' }, viaRecovery.sid), 'logout')
  const third = await must(post({ action: 'password', identifier: adminMail, password: 'A long personal passphrase 2027' }), 'password')
  await refused(post({ action: 'mfa', code: globalThis.recovery[0] }, third.sid), 401, 'a recovery code works once')
  admin = (await must(post({ action: 'mfa', code: await freshCode() }, third.sid), 'mfa')).sid
  assert.match((await get('/admin', admin)).html, /Administration/)
})

test('Students are provisioned only by the administrator and must change the temporary password', async () => {
  const created = await must(post({ action: 'lab.student', email: 'Intern@Example.test', name: 'Nusrat Jahan', studentId: 'ai4bd-2027-001', team: '', supervisor: 'Dr. Rahman', duration: '6 months' }, admin), 'provision')
  assert.match(created.credentials.password, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/)
  assert.equal(created.credentials.studentId, 'AI4BD-2027-001', 'student ids are normalised')
  assert.equal(created.credentials.address, 'intern@example.test')
  const account = await db.get('account', hash('intern@example.test'))
  assert.equal(account.mustChangePassword, true)
  assert.equal(account.verifiedAt > 0, true, 'the administrator confirmed the address')
  assert.equal(JSON.stringify(await db.get('credential', hash('intern@example.test'))).includes(created.credentials.password), false)
  await refused(post({ action: 'lab.student', email: 'intern@example.test', name: 'Dup', studentId: 'AI4BD-2027-002' }, admin), 409, 'duplicate email')
  await refused(post({ action: 'lab.student', email: 'second@example.test', name: 'Dup', studentId: 'AI4BD-2027-001' }, admin), 409, 'duplicate student id')
  await refused(post({ action: 'lab.student', email: 'third@example.test', name: 'Bad', studentId: 'bad id' }, admin), 400, 'invalid student id')
  await refused(post({ action: 'lab.student', email: adminMail, name: 'No', studentId: 'AI4BD-2027-009' }, admin), 400, 'administrator address')
  // Nobody else can provision: not an anonymous request, not the student, not a legacy staff member.
  await refused(post({ action: 'lab.student', email: 'x@example.test', name: 'X', studentId: 'X-1' }), 401, 'anonymous')
  const first = await must(post({ action: 'password', identifier: 'intern@example.test', password: created.credentials.password }), 'student first sign-in')
  assert.equal(first.path, '/dashboard')
  student = first.sid
  assert.equal((await get('/lab/tasks', student)).location, '/account/security?required=1')
  await refused(post({ action: 'lab.profile', name: 'X' }, student), 403, 'profile before the password change')
  await refused(post({ action: 'changePassword', identifier: 'intern@example.test', password: created.credentials.password, newPassword: created.credentials.password, confirmPassword: created.credentials.password }, student), 400, 'temporary password reuse')
  await must(post({ action: 'changePassword', identifier: 'intern@example.test', password: created.credentials.password, newPassword: 'My own long research password', confirmPassword: 'My own long research password' }, student), 'student change')
  const signedIn = await must(post({ action: 'password', identifier: 'intern@example.test', password: 'My own long research password' }), 'student sign-in')
  assert.equal(signedIn.path, '/dashboard')
  student = signedIn.sid
  const dash = await get('/dashboard', student)
  assert.equal(dash.status, 200)
  for (const text of ['Good ', 'Student Research Intern', 'AI4BD-2027-001', 'Dr. Rahman', 'Active tasks', 'No deadlines in the next seven days', 'No project assigned yet', 'No submissions yet', 'Not started'])
    assert.ok(dash.html.includes(text), text)
  assert.equal((await get('/admin', student)).status, 403, 'students never see the administration')
  const second = await must(post({ action: 'lab.student', email: 'second@example.test', name: 'Tanvir Hasan', studentId: 'AI4BD-2027-002', team: 'NLP' }, admin), 'provision second')
  const secondFirst = await must(post({ action: 'password', identifier: 'second@example.test', password: second.credentials.password }), 'second first sign-in')
  await must(post({ action: 'changePassword', identifier: 'second@example.test', password: second.credentials.password, newPassword: 'Another long research password', confirmPassword: 'Another long research password' }, secondFirst.sid), 'second change')
  other = (await must(post({ action: 'password', identifier: 'second@example.test', password: 'Another long research password' }), 'second sign-in')).sid
})

test('A student cannot change administrator-controlled fields or gain a role', async () => {
  await refused(post({ action: 'lab.profile', name: 'Nusrat Jahan', studentId: 'HACK-1' }, student), 400, 'studentId from a student')
  await refused(post({ action: 'lab.profile', name: 'Nusrat Jahan', role: 'Administrator' }, student), 400, 'role from a student')
  await refused(post({ action: 'lab.profile', name: 'Nusrat Jahan', status: 'Active', email: 'admin-lab@example.test' }, student), 400, 'email from a student')
  await refused(post({ action: 'lab.studentStatus', email: 'second@example.test', status: 'Active' }, student), 403, 'status')
  await refused(post({ action: 'lab.passwordReset', email: 'second@example.test' }, student), 403, 'reset')
  await refused(post({ action: 'lab.mfaSetup' }, student), 403, 'mfa setup')
  await refused(post({ action: 'role', email: 'intern@example.test', role: 'admin' }, student), 403, 'legacy role grant')
  assert.equal((await db.get('labStudent', hash('intern@example.test'))).studentId, 'AI4BD-2027-001')
})

test('Task lifecycle: assignment, progress, GitHub submission, review, revision and administrator-only completion', async () => {
  const assigned = await must(post({ action: 'lab.task', student: 'intern@example.test', title: 'Reproduce the baseline', description: 'Run the published baseline.', priority: 'High', deadline: '2099-01-15', deliverables: 'Notebook and results table' }, admin), 'assign')
  assert.match(assigned.message, /assigned/)
  taskId = (await db.list('labTask', 'intern@example.test'))[0].id
  assert.equal((await db.get('labTask', taskId)).status, 'To Do')
  await refused(post({ action: 'lab.task', student: 'second@example.test', title: 'X', deadline: '2099-01-01' }, student), 403, 'students cannot assign')
  await refused(post({ action: 'lab.task', student: 'nobody@example.test', title: 'X', deadline: '2099-01-01' }, admin), 404, 'unknown student')
  await refused(post({ action: 'lab.task', student: 'intern@example.test', title: 'X', deadline: '2099-01-01', start: '2099-02-01' }, admin), 400, 'deadline before start')
  await refused(post({ action: 'lab.taskSubmit', id: taskId, repo: 'https://github.com/nusrat/baseline' }, student), 400, 'submit before start')
  await must(post({ action: 'lab.taskStart', id: taskId }, student), 'start')
  await refused(post({ action: 'lab.taskStart', id: taskId }, student), 400, 'start twice')
  await refused(post({ action: 'lab.taskProgress', id: taskId, progress: '150' }, student), 400, 'progress range')
  await must(post({ action: 'lab.taskProgress', id: taskId, progress: '40' }, student), 'progress')
  await refused(post({ action: 'lab.taskSubmit', id: taskId, repo: 'https://gitlab.com/nusrat/baseline' }, student), 400, 'non-GitHub link')
  await refused(post({ action: 'lab.taskSubmit', id: taskId, repo: 'http://github.com/nusrat/baseline' }, student), 400, 'plain http')
  await must(post({ action: 'lab.taskSubmit', id: taskId, repo: 'https://github.com/nusrat/baseline' }, student), 'submit')
  assert.equal((await db.get('labTask', taskId)).status, 'Submitted')
  await refused(post({ action: 'lab.taskReview', id: taskId, status: 'Completed', feedback: 'self' }, student), 403, 'student cannot approve')
  await refused(post({ action: 'lab.taskReview', id: taskId, status: 'Completed', feedback: '' }, other), 403, 'another student cannot approve')
  await refused(post({ action: 'lab.taskReview', id: taskId, status: 'In Progress', feedback: '' }, admin), 400, 'revision needs an explanation')
  await must(post({ action: 'lab.taskReview', id: taskId, status: 'Under Review', feedback: '' }, admin), 'under review')
  await must(post({ action: 'lab.taskReview', id: taskId, status: 'In Progress', feedback: 'Add the confidence intervals.' }, admin), 'revision')
  const revised = await db.get('labTask', taskId)
  assert.equal(revised.status, 'In Progress')
  assert.equal(revised.feedback, 'Add the confidence intervals.')
  assert.equal(revised.history.length, 4)
  const page = await get('/lab/tasks/' + taskId, student)
  assert.match(page.html, /Add the confidence intervals/)
  assert.match(page.html, /Reproduce the baseline/)
  assert.match((await get('/lab/reviews', student)).html, /Add the confidence intervals/)
  const inbox = await db.list('mail', 'intern@example.test')
  assert.ok(inbox.some((m) => /needs revision/.test(m.subject)), 'in-app notification')
  await must(post({ action: 'lab.taskSubmit', id: taskId, repo: 'https://github.com/nusrat/baseline/tree/v2' }, student), 'resubmit')
  await must(post({ action: 'lab.taskReview', id: taskId, status: 'Under Review', feedback: '' }, admin), 'review again')
  await must(post({ action: 'lab.taskReview', id: taskId, status: 'Completed', feedback: 'Approved.' }, admin), 'complete')
  assert.equal((await db.get('labTask', taskId)).status, 'Completed')
  await refused(post({ action: 'lab.taskReview', id: taskId, status: 'In Progress', feedback: 'late' }, admin), 400, 'completed tasks are final')
  assert.match((await get('/dashboard', student)).html, /Completed tasks/)
})

test('Cross-student isolation: records, pages and files of one student are invisible to another', async () => {
  assert.equal((await get('/lab/tasks/' + taskId, other)).status, 404)
  await refused(post({ action: 'lab.taskStart', id: taskId }, other), 404, 'start another student\'s task')
  await refused(post({ action: 'lab.taskProgress', id: taskId, progress: '1' }, other), 404, 'update another student\'s task')
  assert.equal((await get('/lab/tasks', other)).html.includes('Reproduce the baseline'), false)
  const photo = await must(upload(png, 'image/png', { name: 'me.png', purpose: 'photo' }, student), 'photo')
  assert.match(photo.id, /^FILE-[A-F0-9]{12}$/)
  assert.equal((await get('/files/' + photo.id, student)).status, 200)
  assert.equal((await get('/files/' + photo.id, student)).type, 'image/png')
  assert.equal((await get('/files/' + photo.id, admin)).status, 200, 'the administrator may read student files')
  assert.equal((await get('/files/' + photo.id, other)).status, 404)
  assert.equal((await get('/files/' + photo.id)).status, 404, 'anonymous')
  await refused(post({ action: 'lab.fileRemove', id: photo.id }, other), 404, 'remove another student\'s file')
  await refused(upload(png, 'image/png', { name: 'x.png', purpose: 'document', student: 'intern@example.test' }, other), 403, 'students cannot add internship documents')
  await refused(upload(png, 'image/png', { name: 'x.png', purpose: 'photo' }), 401, 'anonymous upload')
  await refused(upload(pdf, 'image/png', { name: 'fake.png', purpose: 'photo' }, student), 400, 'declared type does not match the signature')
  await refused(upload(Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]), 'image/png', { name: 'big.png', purpose: 'photo' }, student), 413, 'oversize')
  const replaced = await must(upload(png, 'image/png', { name: 'new.png', purpose: 'photo' }, student), 'replace photo')
  assert.notEqual(replaced.id, photo.id)
  assert.equal(await db.get('labFile', photo.id), null, 'the previous photo is removed')
  assert.match((await get('/lab/profile', student)).html, new RegExp('/files/' + replaced.id))
})

test('Profile, skills and the administrator record', async () => {
  await must(post({ action: 'lab.profile', name: 'Nusrat Jahan', phone: '+8801712345678', institution: 'BUET', department: 'CSE', qualification: 'BSc', interests: 'Low-resource NLP', biography: 'Research intern.', languages: 'Python', github: 'https://github.com/nusrat', linkedin: 'https://linkedin.com/in/nusrat', orcid: '0000-0002-1825-0097' }, student), 'profile')
  await refused(post({ action: 'lab.profile', name: 'Nusrat Jahan', github: 'javascript:alert(1)' }, student), 400, 'unsafe link')
  const page = await get('/lab/profile', student)
  for (const text of ['Low-resource NLP', 'BUET', 'Student ID', 'AI4BD-2027-001', 'Dr. Rahman', 'maintained by the administrator']) assert.ok(page.html.includes(text), text)
  await must(post({ action: 'lab.skill', skill: 'Python', level: 'Working', note: 'Two projects' }, student), 'skill')
  await must(post({ action: 'lab.skill', skill: 'Model Evaluation', level: 'Learning' }, student), 'skill 2')
  await refused(post({ action: 'lab.skill', skill: 'Made up skill', level: 'Learning' }, student), 400, 'unknown skill')
  await refused(post({ action: 'lab.skill', skill: 'Python', level: 'Expert', verified: 'yes' }, student), 400, 'unknown level')
  let skill = await db.get('labSkill', hash('intern@example.test|Python'))
  assert.equal(skill.verified, undefined, 'self-reported only')
  assert.match((await get('/lab/skills', student)).html, /Self-reported/)
  assert.doesNotMatch((await get('/lab/skills', student)).html, /Verified/)
  await refused(post({ action: 'lab.skillVerify', email: 'intern@example.test', skill: 'Python', verified: 'yes' }, student), 403, 'students cannot verify')
  await must(post({ action: 'lab.skillVerify', email: 'intern@example.test', skill: 'Python', verified: 'yes' }, admin), 'verify')
  skill = await db.get('labSkill', hash('intern@example.test|Python'))
  assert.equal(skill.verified, true)
  assert.match((await get('/lab/skills', student)).html, /Verified/)
  await must(post({ action: 'lab.skill', skill: 'Python', level: 'Advanced', note: 'Three projects' }, student), 'self-update keeps the verification')
  assert.equal((await db.get('labSkill', hash('intern@example.test|Python'))).verified, true)
  await refused(post({ action: 'lab.studentUpdate', email: 'intern@example.test', name: 'Nusrat Jahan', studentId: 'AI4BD-2027-002', joined: '2027-01-05' }, admin), 409, 'student id taken')
  await refused(post({ action: 'lab.studentUpdate', email: 'intern@example.test', name: 'Nusrat Jahan', studentId: 'AI4BD-2027-001', joined: 'tomorrow' }, admin), 400, 'invalid joining date')
  await must(post({ action: 'lab.studentUpdate', email: 'intern@example.test', name: 'Nusrat Jahan', studentId: 'AI4BD-2027-001', team: 'NLP', supervisor: 'Dr. Karim', duration: '12 months', joined: '2027-01-05' }, admin), 'update')
  const record = await db.get('labStudent', hash('intern@example.test'))
  assert.equal(record.supervisor, 'Dr. Karim')
  assert.equal(record.team, 'NLP')
  assert.equal((await db.get('labStudentId', 'AI4BD-2027-001')).email, 'intern@example.test')
  assert.match((await get('/lab/profile', student)).html, /Dr\. Karim/)
  assert.match((await get('/admin?tab=students', admin)).html, /Nusrat Jahan/)
  assert.match((await get('/admin?tab=students&q=karim', admin)).html, /Nusrat Jahan/, 'search by supervisor')
})

test('Weekly reports: Dhaka week, draft, submit, approve, revisions, history and overdue reminders', async () => {
  assert.equal(weekEnding(Date.parse('2027-01-03T10:00:00Z')), '2027-01-03', 'Sunday belongs to the week ending that Sunday')
  assert.equal(weekEnding(Date.parse('2027-01-04T00:30:00Z')), '2027-01-10', 'Monday 06:30 in Dhaka opens the week ending the coming Sunday')
  assert.equal(weekEnding(Date.parse('2027-01-04T18:30:00Z')), '2027-01-10', 'the same instant expressed from the UTC date gives the same week')
  assert.equal(weekEnding(Date.parse('2027-01-09T18:30:00Z')), '2027-01-10', 'Sunday 00:30 in Dhaka already belongs to the week ending that day')
  assert.equal(weekEnding(Date.parse('2027-01-04T03:00:00Z')), '2027-01-10', 'Monday reports belong to the following week')
  assert.equal(dueMs('2027-01-03'), Date.parse('2027-01-03T23:59:00+06:00'), 'Sunday 23:59 Dhaka')
  const week = weekEnding(Date.now())
  await refused(post({ action: 'lab.report', week: weekStart(week, 0) === week ? '2099-01-04' : '2099-01-04', mode: 'submit', activities: 'a', tasksCompleted: 'b', research: 'c', outcomes: 'd', plan: 'e' }, student), 400, 'future week')
  await refused(post({ action: 'lab.report', week, mode: 'submit', activities: '', tasksCompleted: 'b', research: 'c', outcomes: 'd', plan: 'e' }, student), 400, 'required fields')
  await refused(post({ action: 'lab.report', week, mode: 'draft', links: 'javascript:alert(1)' }, student), 400, 'unsafe link')
  const draft = await must(post({ action: 'lab.report', week, mode: 'draft', activities: 'Read three papers', plan: '' }, student), 'draft')
  assert.match(draft.message, /Draft saved/)
  assert.equal((await db.get('labReport', hash('intern@example.test|' + week))).status, 'Draft')
  await refused(post({ action: 'lab.reportReview', id: hash('intern@example.test|' + week), status: 'Approved' }, admin), 400, 'cannot review a draft')
  await must(post({ action: 'lab.report', week, mode: 'submit', activities: 'Read three papers', tasksCompleted: 'Baseline reproduced', research: 'Literature on low-resource NLP', experiments: 'One run', results: 'F1 0.61', challenges: 'GPU time', outcomes: 'Learned evaluation', plan: 'Try augmentation', links: 'https://github.com/nusrat/baseline' }, student), 'submit')
  const id = hash('intern@example.test|' + week)
  assert.equal((await db.get('labReport', id)).status, 'Submitted')
  await refused(post({ action: 'lab.report', week, mode: 'submit', activities: 'again', tasksCompleted: 'a', research: 'b', outcomes: 'c', plan: 'd' }, student), 409, 'already submitted')
  await refused(post({ action: 'lab.reportReview', id, status: 'Revision requested', feedback: '' }, admin), 400, 'revision needs feedback')
  await must(post({ action: 'lab.reportReview', id, status: 'Revision requested', feedback: 'Add the evaluation table.' }, admin), 'revision')
  assert.equal((await db.get('labReport', id)).history.length, 2)
  await must(post({ action: 'lab.report', week, mode: 'submit', activities: 'Read three papers', tasksCompleted: 'Baseline reproduced', research: 'Literature on low-resource NLP', experiments: 'One run', results: 'F1 0.61 (table added)', challenges: 'GPU time', outcomes: 'Learned evaluation', plan: 'Try augmentation' }, student), 'resubmit')
  await must(post({ action: 'lab.reportReview', id, status: 'Approved', feedback: 'Good progress.' }, admin), 'approve')
  assert.equal((await db.get('labReport', id)).history.length, 4, 'history is kept: submitted, revision requested, resubmitted, approved')
  const page = await get('/lab/reports/' + week, student)
  assert.match(page.html, /Good progress\./)
  assert.match(page.html, /Sunday 23:59 Dhaka time/)
  assert.match(await get('/admin?tab=weekly-reports', admin).then((r) => r.html), /Weekly reports/)
  // The deadline is configurable by the administrator.
  await must(post({ action: 'lab.settings', reportDay: '5', reportTime: '18:00' }, admin), 'settings')
  assert.match((await get('/lab/reports', student)).html, /Friday at 18:00 Dhaka time/)
  await refused(post({ action: 'lab.settings', reportDay: '9', reportTime: '18:00' }, admin), 400, 'invalid weekday')
  await refused(post({ action: 'lab.settings', reportDay: '0', reportTime: '25:00' }, admin), 400, 'invalid time')
  // Overdue reminder: one per student and week, only for active students without a submitted report.
  const monday = Date.parse('2027-01-04T04:00:00Z')
  await write((tx) => tx.set('labSettings', 'lab', { reportDay: 0, reportTime: '23:59' }))
  const before = (await db.list('mail', 'second@example.test')).length
  const queued = await write((tx) => reminders(tx, monday))
  assert.ok(queued >= 1, 'reminder queued')
  const after = (await db.list('mail', 'second@example.test'))
  assert.ok(after.some((m) => /Weekly report overdue/.test(m.subject)))
  assert.equal(after.length, before + 1, 'exactly one reminder')
  assert.equal((await db.list('mail', 'intern@example.test')).some((m) => /Weekly report overdue/.test(m.subject)), false, 'an approved report is never reminded')
  assert.equal(await write((tx) => reminders(tx, monday + 3600000)), 0, 'not repeated')
})

test('Submissions keep versions and review history; only pending work can be revised', async () => {
  const created = await must(post({ action: 'lab.submission', title: 'Baseline notebook', repo: 'https://github.com/nusrat/baseline', description: 'Reproduced baseline', methodology: 'Published code', results: 'F1 0.61', limitations: 'Small dataset', reproducibility: 'Run notebook 01' }, student), 'create')
  const id = created.path.split('/').at(-1)
  assert.equal((await db.get('labSubmission', id)).status, 'Pending')
  await refused(post({ action: 'lab.submission', title: 'X', repo: 'https://bitbucket.org/x/y', description: 'd', methodology: 'm', results: 'r' }, student), 400, 'non-GitHub repository')
  await must(post({ action: 'lab.submissionReview', id, status: 'Revision requested', feedback: 'Add the seeds.' }, admin), 'revision')
  await must(post({ action: 'lab.submission', id, title: 'Baseline notebook', repo: 'https://github.com/nusrat/baseline', description: 'Reproduced baseline', methodology: 'Published code, seeds fixed', results: 'F1 0.61', limitations: 'Small dataset', reproducibility: 'Run notebook 01' }, student), 'revise')
  const record = await db.get('labSubmission', id)
  assert.equal(record.versions.length, 1)
  assert.equal(record.versions[0].status, 'Revision requested')
  assert.equal(record.status, 'Pending')
  await refused(post({ action: 'lab.submission', id, title: 'X', repo: 'https://github.com/nusrat/baseline', description: 'd', methodology: 'm', results: 'r' }, other), 404, 'another student cannot revise')
  await refused(post({ action: 'lab.submissionReview', id, status: 'Accepted' }, other), 403, 'another student cannot review')
  await must(post({ action: 'lab.submissionReview', id, status: 'Accepted', feedback: 'Solid.' }, admin), 'accept')
  await refused(post({ action: 'lab.submission', id, title: 'X', repo: 'https://github.com/nusrat/baseline', description: 'd', methodology: 'm', results: 'r' }, student), 409, 'accepted work is closed')
  const page = await get('/lab/submissions/' + id, student)
  assert.match(page.html, /Previous versions/)
  assert.match(page.html, /Solid\./)
})

test('Projects: ten research-to-product milestones, student progress and administrator confirmation', async () => {
  const created = await must(post({ action: 'lab.project', title: 'Bangla question answering', problem: 'Answers for Bangla questions', objectives: 'F1 above 0.7', description: 'Open-domain QA', methodology: 'Fine-tune and evaluate', deliverables: 'Model card and demo', supervisor: 'Dr. Karim', start: '2027-01-01', deadline: '2027-06-30', repo: 'https://github.com/ai4bd/qa' }, admin), 'project')
  projectId = created.id
  assert.match(projectId, /^PRJ-[A-F0-9]{12}$/, 'the created project id is returned')
  const project = await db.get('labProject', projectId)
  assert.equal(project.milestones.length, 10)
  assert.deepEqual(project.milestones.map((m) => m.status), Array(10).fill('Not started'))
  assert.equal((await get('/lab/projects', student)).html.includes('Bangla question answering'), false, 'not assigned yet')
  await refused(post({ action: 'lab.projectMembers', id: projectId, add: 'nobody@example.test' }, admin), 404, 'unknown member')
  await must(post({ action: 'lab.projectMembers', id: projectId, add: 'intern@example.test' }, admin), 'assign')
  assert.match((await get('/lab/projects', student)).html, /Bangla question answering/)
  await refused(post({ action: 'lab.milestone', project: projectId, step: '0', status: 'Completed' }, student), 400, 'students cannot complete milestones')
  await refused(post({ action: 'lab.milestone', project: projectId, step: '0', status: 'In progress' }, other), 404, 'only assigned students update milestones')
  await must(post({ action: 'lab.milestone', project: projectId, step: '0', status: 'Ready for review', evidence: 'https://github.com/ai4bd/qa/issues/1', notes: 'Scoped to factual questions', limitations: 'No opinion questions' }, student), 'milestone')
  await refused(post({ action: 'lab.milestoneReview', id: projectId, step: '0', decision: 'Completed' }, student), 403, 'confirmation is administrative')
  await must(post({ action: 'lab.milestoneReview', id: projectId, step: '0', decision: 'In progress', note: 'Add the success metric.' }, admin), 'return')
  await must(post({ action: 'lab.milestone', project: projectId, step: '0', status: 'Ready for review', evidence: 'https://github.com/ai4bd/qa/issues/1', notes: 'Scoped; success metric added', limitations: 'No opinion questions' }, student), 'milestone again')
  await must(post({ action: 'lab.milestoneReview', id: projectId, step: '0', decision: 'Completed', note: 'Confirmed.' }, admin), 'confirm')
  const page = await get('/lab/projects/' + projectId, student)
  assert.match(page.html, /10% of 10 milestones completed/)
  assert.match(page.html, /No opinion questions/)
  assert.match((await get('/admin?tab=projects&id=' + projectId, admin)).html, /1 of 10 milestones completed/)
})

test('Experiments record negative results; ideas, announcements, meetings and documents', async () => {
  await must(post({ action: 'lab.experiment', title: 'Augmentation run', project: projectId, date: '2027-01-02', outcome: 'Negative', hypothesis: 'Augmentation helps', method: 'Compare F1', dataset: 'SQuAD-bn', results: 'F1 fell to 0.55', limitations: 'Two runs only', evidence: 'https://github.com/ai4bd/qa/runs/2' }, student), 'experiment')
  assert.match((await get('/lab/experiments', student)).html, /Negative/)
  await refused(post({ action: 'lab.experiment', title: 'X', date: '2027-01-02', outcome: 'Great', hypothesis: 'h', method: 'm', results: 'r' }, student), 400, 'outcome must be one of the listed values')
  await must(post({ action: 'lab.idea', title: 'Cross-lingual retrieval', summary: 'Use multilingual embeddings', problem: 'Limited Bangla data', approach: 'Index with embeddings' }, student), 'idea')
  const idea = (await db.list('labIdea', 'intern@example.test'))[0]
  await must(post({ action: 'lab.ideaStatus', id: idea.id, status: 'Adopted' }, admin), 'adopt')
  assert.equal((await db.get('labIdea', idea.id)).status, 'Adopted')
  await refused(post({ action: 'lab.ideaStatus', id: idea.id, status: 'Adopted' }, student), 403, 'students cannot adopt')
  await must(post({ action: 'lab.team', name: 'Computer Vision', lead: 'Dr. Rahman', description: 'Vision team' }, admin), 'team')
  const team = (await db.list('labTeam')).find((t) => t.name === 'Computer Vision')
  await must(post({ action: 'lab.announcement', title: 'Weekly seminar', body: 'Fridays at 10 am.', category: 'Meetings', audience: team.id, published: 'yes' }, admin), 'announcement to a team')
  assert.equal((await get('/lab/announcements', student)).html.includes('Weekly seminar'), false, 'other teams do not see it')
  await must(post({ action: 'lab.announcement', title: 'Dataset deadline', body: 'Submit dataset cards by Sunday.', category: 'Deadlines', published: 'yes', pinned: 'yes' }, admin), 'announcement')
  const announcements = await get('/lab/announcements', student)
  assert.match(announcements.html, /Dataset deadline/)
  assert.ok(announcements.html.indexOf('Dataset deadline') < announcements.html.indexOf('Weekly seminar') || !announcements.html.includes('Weekly seminar'))
  assert.ok((await db.list('mail', 'intern@example.test')).some((m) => /Announcement: Dataset deadline/.test(m.subject)))
  // Meetings are entered in Dhaka time, stored in UTC and shown in Dhaka time.
  await must(post({ action: 'lab.meeting', title: 'Reading group', startsAt: '2027-01-08T16:00:00.000Z', duration: '60', location: 'https://meet.example.test/room', agenda: 'Paper 3', audience: '' }, admin), 'meeting')
  const meeting = (await db.list('labMeeting'))[0]
  assert.equal(meeting.startsAt, Date.parse('2027-01-08T16:00:00.000Z'))
  assert.match((await get('/lab/calendar', student)).html, /8 Jan 2027, 22:00/, '16:00 UTC is shown as 22:00 Dhaka time')
  await refused(post({ action: 'lab.meeting', title: 'X', startsAt: 'yesterday', duration: '60' }, admin), 400, 'invalid date')
  await refused(post({ action: 'lab.meeting', title: 'X', startsAt: '2027-01-08T16:00:00.000Z', duration: '600' }, admin), 400, 'duration range')
  const document = await must(upload(pdf, 'application/pdf', { name: 'offer.pdf', purpose: 'document', title: 'Internship agreement', category: 'Internship document', student: 'intern@example.test' }, admin), 'document')
  assert.equal((await get('/files/' + document.id, student)).status, 200)
  assert.equal((await get('/files/' + document.id, other)).status, 404)
  assert.equal((await get('/files/' + document.id, admin)).status, 200)
  const documents = await get('/lab/documents', student)
  assert.match(documents.html, /Internship agreement/)
  assert.match((await get('/admin?tab=documents', admin)).html, /Internship agreement/)
  const evidence = await must(upload(pdf, 'application/pdf', { name: 'results.pdf', purpose: 'evidence', title: 'Run logs', category: 'Research evidence' }, student), 'evidence')
  assert.ok((await db.list('labDocument', 'intern@example.test')).some((d) => d.fileId === evidence.id))
  await must(post({ action: 'lab.fileRemove', id: evidence.id }, student), 'remove own evidence')
  assert.equal(await db.get('labFile', evidence.id), null)
  await refused(post({ action: 'lab.fileRemove', id: document.id }, student), 403, 'administrator documents are not removed by students')
})

test('CSV import validates every row and reports rejected lines without partial accounts', async () => {
  const parsed = csv('email,name,studentId,team\n"a@b.test","Doe, Jane",ID-1,NLP\n,,ID-2,\n')
  assert.deepEqual(parsed.map((r) => r.record.email), ['a@b.test', ''])
  const rows = 'email,name,studentId,team,supervisor,duration\ncsv1@example.test,One,CSV-001,NLP,Dr. X,3 months\ncsv2@example.test,Two,CSV-001,,,,invalid line\n'
  const result = await must(post({ action: 'lab.import', csv: rows }, admin), 'import')
  assert.equal(result.created.length, 1)
  assert.equal(result.errors.length, 1)
  assert.equal(result.errors[0].line, 3, 'line numbers count the header as line 1')
  assert.match(result.created[0].password, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/)
  assert.equal(await db.get('account', hash('csv2@example.test')), null, 'a rejected row creates nothing')
  assert.equal((await db.get('labStudentId', 'CSV-001')).email, 'csv1@example.test')
  await refused(post({ action: 'lab.import', csv: 'a,b\n1,2' }, admin), 400, 'missing columns')
  await refused(post({ action: 'lab.import', csv: 'email,name,studentId\n' + Array.from({ length: 61 }, (_, i) => `x${i}@example.test,X,CSV-X${i}`).join('\n') }, admin), 400, 'row limit')
  const csvAccount = await db.get('account', hash('csv1@example.test'))
  assert.equal(csvAccount.mustChangePassword, true)
})

test('Suspension ends access immediately: sessions, sign-in and recovery; administrators cannot be reset from the panel', async () => {
  const reset = await must(post({ action: 'lab.passwordReset', email: 'second@example.test' }, admin), 'reset')
  assert.match(reset.credentials.password, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/)
  assert.equal((await db.get('account', hash('second@example.test'))).mustChangePassword, true)
  assert.equal((await db.list('session', 'second@example.test')).length, 0, 'reset revokes sessions')
  assert.equal((await get('/dashboard', other)).html.includes('Good '), false)
  await refused(post({ action: 'lab.passwordReset', email: adminMail }, admin), 400, 'administrator password is not reset here')
  const second = await must(post({ action: 'password', identifier: 'second@example.test', password: reset.credentials.password }), 'second sign-in after reset')
  await must(post({ action: 'changePassword', identifier: 'second@example.test', password: reset.credentials.password, newPassword: 'Third long research password', confirmPassword: 'Third long research password' }, second.sid), 'change')
  other = (await must(post({ action: 'password', identifier: 'second@example.test', password: 'Third long research password' }), 'sign in')).sid
  assert.equal((await get('/lab/tasks', other)).status, 200)
  await must(post({ action: 'lab.studentStatus', email: 'second@example.test', status: 'Suspended' }, admin), 'suspend')
  assert.equal((await db.list('session', 'second@example.test')).length, 0, 'sessions revoked')
  assert.match((await get('/lab/tasks', other)).html, /Research Lab Member Portal/)
  assert.equal((await get('/files/' + (await db.list('labFile', 'second@example.test'))[0]?.id || 'FILE-000000000000', other)).status, 404)
  await refused(post({ action: 'password', identifier: 'second@example.test', password: 'Third long research password' }), 403, 'suspended sign-in')
  await refused(post({ action: 'code', email: 'second@example.test', intent: 'recovery' }), 403, 'suspended recovery')
  await refused(post({ action: 'lab.task', student: 'second@example.test', title: 'X', deadline: '2099-01-01' }, admin), 400, 'tasks need an active account')
  await must(post({ action: 'lab.studentStatus', email: 'second@example.test', status: 'Active' }, admin), 'reactivate')
  assert.equal((await post({ action: 'password', identifier: 'second@example.test', password: 'Third long research password' })).http, 200)
  await must(post({ action: 'lab.studentStatus', email: 'second@example.test', status: 'Archived' }, admin), 'archive')
  assert.equal((await get('/admin?tab=students', admin)).html.includes('Archived'), true)
})

test('Administrator lists are paginated in the database and every administrative action is audited', async () => {
  // The newest entries come first; the earlier ones are on the following pages.
  const pages = [await get('/admin?tab=audit', admin), await get('/admin?tab=audit&page=2', admin)]
  assert.match(pages[0].html, /Student record updated|Student account provisioned/)
  const audit = pages.map((p) => p.html).join('\n')
  for (const event of ['Student account provisioned', 'Task assigned', 'Task under review', 'Weekly report approved', 'Submission accepted', 'Milestone completed', 'Multi-factor authentication enrolled', 'Student account suspended', 'Temporary password issued', 'Weekly report deadline changed', 'Skill verified'])
    assert.ok(audit.includes(event), event)
  assert.ok(pages[0].html.indexOf('Student account suspended') < pages[0].html.indexOf('Student account provisioned') || !pages[0].html.includes('Student account provisioned'), 'newest first')
  for (const page of pages) {
    assert.doesNotMatch(page.html, new RegExp(globalThis.recovery[0]), 'recovery codes never reach the audit')
    assert.doesNotMatch(page.html, /digest|"salt"/)
  }
  const csvRows = 'email,name,studentId\n' + Array.from({ length: 30 }, (_, i) => `page${i}@example.test,Paged ${i},PAGE-${String(i).padStart(3, '0')}`).join('\n')
  await must(post({ action: 'lab.import', csv: csvRows }, admin), 'import 30')
  const first = await get('/admin?tab=students', admin), second = await get('/admin?tab=students&page=2', admin)
  assert.match(first.html, /Page 1 of 2/)
  assert.equal((first.html.match(/PAGE-\d{3}/g) || []).length, 25)
  assert.equal((second.html.match(/PAGE-\d{3}/g) || []).length, 5, 'the newest students come first: the remaining five on the last page beside the three earlier students')
  assert.equal((await get('/admin?tab=students&page=99', admin)).html.includes('Page 2 of 2'), true, 'page numbers are bounded')
  assert.match((await get('/admin', admin)).html, /Total students/)
  assert.match((await get('/admin', admin)).html, /Overdue tasks/)
})

test('Anonymous visitors and legacy entry points cannot reach private lab pages or actions', async () => {
  for (const path of ['/lab/tasks', '/lab/profile', '/dashboard', '/admin?tab=students'])
    assert.match((await get(path)).html, /<h1>Research Lab Member Portal<\/h1>/, path)
  await refused(post({ action: 'lab.task', student: 'intern@example.test', title: 'X', deadline: '2099-01-01' }), 401, 'anonymous action')
  await refused(post({ action: 'lab.profile', name: 'X' }), 401, 'anonymous profile')
  assert.equal((await get('/lab/settings')).location, '/account/security')
  assert.equal((await get('/lab/unknown', student)).status, 404)
  assert.equal((await get('/lab/tasks', student)).html.includes('data-action="logout"'), true)
})

test('Owner-run recovery: a new one-time password and a second-factor reset for the administrator only', async () => {
  const run = (mode) => spawnSync(process.execPath, ['scripts/admin-recover.mjs', mode], { env: { ...env, DATABASE_URL: pg }, encoding: 'utf8' })
  assert.equal(run('other').status, 2, 'a mode is required')
  const enrolled = await db.get('account', hash(adminMail))
  // The administrator has signed in many times in this suite; the sign-in rate limit
  // (ten attempts per fifteen minutes per account) is cleared here because it is
  // exercised by the authorization suite, not by this test.
  await write((tx) => tx.del('quota', hash('pw:' + hash(adminMail))))
  const recovered = run('password')
  assert.equal(recovered.status, 0, recovered.stderr)
  const password = recovered.stdout.match(/shown once, not stored\): (\S+)/)?.[1]
  assert.ok(password && password.length >= 19)
  assert.equal((await db.get('account', hash(adminMail))).mustChangePassword, true)
  assert.equal((await db.list('session', adminMail)).length, 0, 'every administrator session was revoked')
  assert.match((await get('/admin', admin)).html, /<h1>Research Lab Member Portal<\/h1>/, 'the old session is gone')
  await refused(post({ action: 'password', identifier: adminMail, password: 'A long personal passphrase 2027' }), 401, 'the previous password no longer works')
  const signed = await must(post({ action: 'password', identifier: adminMail, password }), 'sign in with the recovered password')
  admin = signed.sid
  if (enrolled?.mfa?.enrolled) {
    // The recovery changes the password only; the enrolled second factor is still required.
    assert.equal(signed.mfa, true, 'the second factor is still required after a password recovery')
    if (currentStep() <= enrolled.mfa.usedStep) await new Promise((r) => setTimeout(r, 31000 - (Date.now() % 30000)))
    admin = (await must(post({ action: 'mfa', code: codeAt(decodeSecret(enrolled.mfa.secret), currentStep()) }, signed.sid), 'second factor')).sid
  }
  assert.equal((await get('/admin', admin)).location, '/account/security?required=1')
  await must(post({ action: 'changePassword', identifier: adminMail, password, newPassword: 'Another personal passphrase 2027', confirmPassword: 'Another personal passphrase 2027' }, admin), 'change')
  if (!enrolled?.mfa?.enrolled) {
    // Enrol here so the reset below is exercised even when this test runs alone.
    const fresh = await must(post({ action: 'password', identifier: adminMail, password: 'Another personal passphrase 2027' }), 'password after change')
    const setup = await must(post({ action: 'lab.mfaSetup' }, fresh.sid), 'setup')
    await must(post({ action: 'lab.mfaConfirm', code: codeAt(decodeSecret(setup.secret), currentStep()) }, fresh.sid), 'confirm')
    await must(post({ action: 'logout' }, fresh.sid), 'logout')
  }
  const pending = await must(post({ action: 'password', identifier: adminMail, password: 'Another personal passphrase 2027' }), 'password')
  assert.equal(pending.mfa, true, 'the second factor is still required')
  const reset = run('mfa')
  assert.equal(reset.status, 0, reset.stderr)
  assert.equal((await db.get('account', hash(adminMail))).mfa, undefined)
  assert.equal((await db.list('session', adminMail)).length, 0)
  const again = await must(post({ action: 'password', identifier: adminMail, password: 'Another personal passphrase 2027' }), 'password after reset')
  assert.equal(again.mfa, undefined, 'no second-factor prompt until a device is enrolled again')
  assert.equal((await get('/admin', again.sid)).location, '/account/security?mfa=1', 'a new device must be enrolled')
  admin = again.sid
  // The audit page itself is behind the enrolment gate, so the records are read from the database.
  const events = (await db.list('audit', adminMail)).map((a) => a.event)
  assert.ok(events.includes('Administrator password recovered by the owner') && events.includes('Administrator second factor reset by the owner'), 'recovery is audited')
})
