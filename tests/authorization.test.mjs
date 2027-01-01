import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedDatabase, resetDatabase } from './helpers/database.mjs'
import { enrolMfa } from './helpers/mfa.mjs'

// Negative authorization tests. Every sensitive operation is refused on the
// server for the wrong identity, the wrong role or the wrong organisation,
// regardless of what the browser shows. Complements the role checks in the
// site and learning suites with explicit cross-account and cross-organisation cases.
const env = process.env,
  folder = mkdtempSync(join(tmpdir(), 'ai4bd-authz-'))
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
  ADMIN_EMAIL: 'ops-authz@example.test',
  AI4BD_SITE_URL: 'https://example.test',
  AI4BD_ENABLE_INDEXING: 'true',
  VERCEL_ENV: '',
})
const { default: handler } = await import('../src/server.mjs')
const { hash, database, close } = await import('../src/db.mjs')
const server = createServer(handler)
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port
after(async () => {
  await new Promise((r) => server.close(r))
  await close()
  rmSync(folder, { recursive: true, force: true })
})
const get = async (path, cookie = '') => {
  const res = await fetch(base + path, { headers: { cookie }, redirect: 'manual' })
  return { status: res.status, html: await res.text(), location: res.headers.get('location') }
}
const post = async (body, cookie = '', headers = {}) => {
  const res = await fetch(base + '/actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-AI4BD': '1', cookie, origin: base, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  let data = {}
  try { data = JSON.parse(text) } catch { /* non-JSON error */ }
  return { ...data, http: res.status, text, sid: res.headers.get('set-cookie')?.split(';')[0] }
}
async function login(email) {
  const password = 'Local fixture for ' + email
  await write(async (db) => {
    if (!(await db.get('account', hash(email)))) await db.set('account', hash(email), { verifiedAt: Date.now() }, email)
  })
  const challenge = await post({ action: 'code', email, intent: 'recovery' })
  await post({ action: 'verify', email, challenge: challenge.challenge, code: challenge.devCode, newPassword: password, confirmPassword: password })
  const signedIn = await post({ action: 'password', identifier: email, password })
  if (email === env.ADMIN_EMAIL) await enrolMfa(post, signedIn.sid)
  return signedIn.sid
}
const { write } = await import('../src/db.mjs')
const db = (await database()).read
const names = { ops: 'ops-authz', teacher: 'authz-teacher', editor: 'authz-editor', reviewer: 'authz-reviewer',
  mentor: 'authz-mentor', partner: 'authz-partner', boss: 'authz-boss', manager1: 'authz-m1', manager2: 'authz-m2',
  learner: 'authz-learner-a', other: 'authz-learner-b', invitee: 'authz-invitee', outsider: 'authz-outsider' }
const mail = (k) => names[k] + '@example.test'
const sids = {}
for (const k of Object.keys(names)) sids[k] = await login(mail(k))
// Roles are granted only by the administrator.
for (const [k, role] of [['teacher', 'instructor'], ['editor', 'editor'], ['reviewer', 'reviewer'], ['mentor', 'mentor'], ['partner', 'partner'], ['boss', 'director']])
  await post({ action: 'role', email: mail(k), role }, sids.ops)
const lms = (action, fields, who) => post({ action: 'lms.' + action, ...fields }, sids[who])
// Fixture steps must succeed, otherwise the negative assertions that follow prove nothing.
const must = async (promise, label) => {
  const result = await promise
  assert.equal(result.http, 200, label + ': ' + result.text)
  return result
}

test('Cross-account isolation: a member cannot read or change another member\'s learning records', async () => {
  const cid = (await must(lms('course', { title: 'Isolation course', summary: 'Summary', mode: 'open', days: '30', capacity: '5', instructor: mail('teacher') }, 'boss'), 'course')).path.split('/').at(-1)
  await must(lms('lesson', { cid, revision: '0', section: 'Unit', title: 'Lesson', body: 'Body', required: 'yes' }, 'teacher'), 'lesson')
  await must(lms('publish', { cid, revision: '1' }, 'boss'), 'publish')
  const joined = await must(lms('join', { cid, name: 'Learner A', consent: 'yes' }, 'learner'), 'join')
  const eid = joined.path.match(/^\/student\/([a-f0-9]+)$/)[1]
  const lesson = (await db.get('release', (await db.get('enrol', eid)).release)).lessons[0].id
  // Another learner has no record of this enrolment and cannot act on it.
  assert.equal((await get('/student/' + eid, sids.other)).status, 404)
  for (const [action, fields] of [
    ['done', { eid, lesson }], ['sharing', { eid, share: 'yes', showName: 'yes' }], ['practice', { eid, response: 'full' }],
    ['start', { eid, lesson }], ['draft', { eid, lesson, attempt: 'x', answer: 'x' }], ['submit', { eid, lesson, attempt: 'x', answer: 'x' }],
  ])
    assert.equal((await lms(action, fields, 'other')).http, 403, action)
  // An outsider cannot even see the room, and the learner's record is unchanged.
  const entry = await db.get('enrol', eid)
  assert.equal(entry.owner, mail('learner'))
  assert.deepEqual(entry.done, [])
  assert.equal(entry.share, undefined)
  // Grading is restricted to the course teacher and never the answer's owner.
  const graded = await lms('grade', { cid, attempt: 'missing', score: '100', comment: 'x' }, 'boss', 409)
  assert.equal(graded.http, 409)
  assert.equal((await lms('grade', { cid, attempt: 'missing', score: '100', comment: 'x' }, 'learner')).http, 403)
})

test('Cross-organisation isolation: a manager cannot touch another organisation\'s seats or workspace', async () => {
  const cid = (await must(lms('course', { title: 'Team course', summary: 'Summary', mode: 'team', days: '0', capacity: '20', instructor: mail('teacher') }, 'boss'), 'course')).path.split('/').at(-1)
  await must(lms('lesson', { cid, revision: '0', section: 'Unit', title: 'Lesson', body: 'Body', required: 'yes' }, 'teacher'), 'lesson')
  await must(lms('publish', { cid, revision: '1' }, 'boss'), 'publish')
  for (const k of ['manager1', 'manager2'])
    await must(lms('company', { cid, email: mail(k), name: 'Org ' + k, capacity: '5' }, 'boss'), 'company ' + k)
  const org1 = (await db.list('company', mail('manager1')))[0].id
  const org2 = (await db.list('company', mail('manager2')))[0].id
  await must(lms('previewInvites', { org: org1, emails: mail('invitee'), days: '10' }, 'manager1'), 'previewInvites')
  const preview = await db.get('invitePreview', hash(mail('manager1') + org1))
  assert.ok(preview, 'invite preview stored')
  await must(lms('invite', { org: org1, nonce: preview.nonce }, 'manager1'), 'invite')
  assert.equal((await db.list('seat', org1)).length, 1, 'one invitation issued')
  const seat = (await db.list('seat', org1))[0].id
  // The second manager cannot open, invite into, remove from or renew seats of the first organisation.
  assert.equal((await get('/business/' + org1, sids.manager2)).status, 403)
  for (const [action, fields] of [
    ['remove', { org: org1, seat }], ['renew', { org: org1, seat, days: '5' }],
    ['previewInvites', { org: org1, emails: mail('outsider'), days: '5' }], ['manager', { org: org1, email: mail('manager2'), disabled: 'yes' }],
  ])
    assert.equal((await lms(action, fields, 'manager2')).http, 403, action)
  // A member without an organisation cannot use the manager actions at all.
  assert.equal((await lms('remove', { org: org2, seat }, 'outsider')).http, 403)
  // The invitation itself is addressed to one mailbox only.
  assert.equal((await lms('accept', { seat, name: 'X', consent: 'yes' }, 'outsider')).http, 403)
  assert.equal((await db.get('seat', seat)).status, 'Invited')
})

test('Role boundaries: each staff role is refused the actions of other roles', async () => {
  const cid = (await must(lms('course', { title: 'Role course', summary: 'Summary', mode: 'open', days: '30', capacity: '5', instructor: mail('teacher') }, 'boss'), 'course')).path.split('/').at(-1)
  await must(lms('lesson', { cid, revision: '0', section: 'Unit', title: 'Lesson', body: 'Body', required: 'yes' }, 'teacher'), 'lesson')
  await must(lms('publish', { cid, revision: '1' }, 'boss'), 'publish')
  const eid = (await must(lms('join', { cid, name: 'Learner', consent: 'yes' }, 'learner'), 'join')).path.match(/^\/student\/([a-f0-9]+)$/)[1]
  // Instructor: teaches their course, nothing else.
  for (const [action, fields] of [
    ['access', { eid, changed: '0', reason: 'x' }], ['issue', { eid }], ['settings', { cid, revision: '1', days: '10' }],
    ['company', { cid, email: mail('manager1'), name: 'Org', capacity: '2' }], ['teamCopy', { cid, capacity: '2' }],
  ])
    assert.equal((await lms(action, fields, 'teacher')).http, 403, 'instructor ' + action)
  assert.equal((await post({ action: 'cohort', id: 'staff-test', title: 'T', description: 'D', tracks: ['ai-ml'], start: '2026-01-01T00:00:00Z', end: '2026-06-01T00:00:00Z', capacity: '5', published: 'yes' }, sids.teacher)).http, 403)
  assert.equal((await post({ action: 'role', email: mail('outsider'), role: 'director' }, sids.teacher)).http, 403)
  assert.equal((await get('/admin', sids.teacher)).status, 403)
  // Editor: content only. No intakes, roles, mail retries or learning administration.
  for (const action of ['role', 'retry'])
    assert.equal((await post({ action, email: mail('outsider'), role: 'mentor', id: 'x' }, sids.editor)).http, 403, 'editor ' + action)
  assert.equal((await post({ action: 'cohort', id: 'editor-test', title: 'T', description: 'D', tracks: ['ai-ml'], start: '2026-01-01T00:00:00Z', end: '2026-06-01T00:00:00Z', capacity: '5', published: 'yes' }, sids.editor)).http, 403)
  assert.equal((await get('/admin/learning', sids.editor)).status, 403)
  // Director: no role grants, no administrator-only retry.
  assert.equal((await post({ action: 'role', email: mail('outsider'), role: 'director' }, sids.boss)).http, 403)
  assert.equal((await post({ action: 'retry', id: 'x' }, sids.boss)).http, 403)
  // Admissions: a reviewer acts only on assigned applications; decisions are the director's.
  const applied = await post({ action: 'apply', cohort: 'demo-accelerate', track: 'ai-ml', second: '', third: '', name: 'Learner A', school: 'School',
    skills: 'Python', statement: 'Statement', hours: '10', consent: 'yes', mode: 'submit' }, sids.learner)
  assert.equal(applied.http, 200, applied.text)
  const id = hash(mail('learner') + '|demo-accelerate')
  assert.ok(await db.get('application', id), 'application stored')
  assert.equal((await post({ action: 'review', id, score: '4', comment: 'ok' }, sids.reviewer)).http, 403)
  assert.equal((await post({ action: 'decision', id, status: 'review', note: '' }, sids.reviewer)).http, 403)
  assert.equal((await post({ action: 'assign', id, email: mail('reviewer') }, sids.reviewer)).http, 403)
  assert.equal((await post({ action: 'decision', id, status: 'rejected', note: '' }, sids.mentor)).http, 403)
  assert.equal((await post({ action: 'feedback', id, comment: 'x' }, sids.mentor)).http, 403)
  assert.equal((await post({ action: 'assessment', id, workId: 'x', comment: 'x', status: 'Approved' }, sids.mentor)).http, 403)
  // The applicant cannot review or decide their own application.
  assert.equal((await post({ action: 'review', id, score: '5', comment: 'self' }, sids.learner)).http, 403)
  assert.equal((await post({ action: 'decision', id, status: 'offered' }, sids.learner)).http, 403)
  // Partner inbox: only partnership-type requests.
  const enquiry = { action: 'inquiry', type: 'contact', name: 'Outsider', email: mail('outsider'), message: 'Hello', nonce: 'authz-1', consent: 'yes' }
  const ticket = await must(post(enquiry, sids.outsider), 'inquiry')
  assert.match(ticket.ref, /^[A-Z]+-/)
  assert.ok(await db.get('ticket', ticket.ref), 'ticket stored')
  assert.equal((await post({ action: 'ticket', id: ticket.ref, status: 'Answered', reply: 'hi' }, sids.partner)).http, 404)
  assert.equal((await db.get('ticket', ticket.ref)).status, 'New')
})

test('Request validation, redirect targets and session boundaries', async () => {
  const anonymous = await post({ action: 'lms.join', cid: 'x', name: 'x', consent: 'yes' })
  assert.equal(anonymous.http, 401)
  // Signed-out visitors see the sign-in page, never the member's panels.
  for (const route of ['/account/security', '/account/profile', '/admin', '/student']) {
    const page = await get(route)
    assert.equal(page.status, 200, route)
    assert.match(page.html, /name="robots" content="noindex,nofollow"/, route)
    assert.match(page.html, /data-action="password"/, route)
    assert.doesNotMatch(page.html, /data-action="changePassword"|data-action="logout"|Sign out/, route)
  }
  // The action endpoint accepts only same-origin JSON with the application's marker header.
  assert.equal((await post({ action: 'logout' }, sids.learner, { 'X-AI4BD': '' })).http, 415)
  assert.equal((await post({ action: 'logout' }, sids.learner, { 'Content-Type': 'text/plain' })).http, 415)
  assert.equal((await post({ action: 'logout' }, sids.learner, { origin: 'https://evil.example' })).http, 403)
  assert.equal((await post({ action: 'logout' }, sids.learner, { 'sec-fetch-site': 'cross-site' })).http, 403)
  assert.equal((await post('{"action":', sids.learner)).http, 400)
  assert.equal((await post({ action: 'inquiry', message: 'x'.repeat(200 * 1024) }, sids.learner)).http, 413)
  assert.equal((await post('[1,2]', sids.learner)).http, 400)
  assert.equal((await post({ action: 'role', email: 'not-an-address', role: 'director' }, sids.ops)).http, 400)
  assert.equal((await fetch(base + '/actions')).status, 404)
  assert.equal((await fetch(base + '/dashboard', { method: 'PUT' })).status, 405)
  // Sign-in never redirects off-site, and every sign-in issues a fresh session cookie.
  const password = 'Local fixture for ' + mail('outsider')
  const signedIn = await post({ action: 'password', identifier: mail('outsider'), password, next: '//evil.example/phish' })
  assert.equal(signedIn.path, '/dashboard')
  assert.ok(signedIn.sid && signedIn.sid !== sids.outsider)
  // A password change revokes every earlier session, including the one that made the change.
  const changed = await post({ action: 'changePassword', identifier: mail('outsider'), password, newPassword: 'Another long fixture pass', confirmPassword: 'Another long fixture pass' }, signedIn.sid)
  assert.equal(changed.http, 200)
  assert.equal(changed.sid, 'ai4bd=', 'session cookie cleared')
  const after = await get('/dashboard', signedIn.sid)
  assert.doesNotMatch(after.html, /data-action="logout"|Sign out/, 'revoked session no longer sees member pages')
  assert.match(after.html, /data-action="password"/)
})

test('Untrusted text is escaped wherever it is rendered', async () => {
  const payload = '<img src=x onerror=alert(1)>"><script>alert(2)</script>'
  await must(post({ action: 'profile', name: payload, bio: payload, url: '', share: 'no' }, sids.other), 'profile')
  for (const route of ['/account/profile', '/dashboard']) {
    const html = (await get(route, sids.other)).html
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&gt;&lt;script&gt;'), route)
    assert.doesNotMatch(html, /<img src=x onerror|<script>alert\(2\)/, route)
  }
  await post({ action: 'content', type: 'stories', slug: 'authz-escaped', title: 'Escaped story', summary: payload, body: payload + '\n\nSecond paragraph',
    image: 'cohort', tag: 'Test', published: 'yes' }, sids.editor)
  const page = await get('/stories/authz-escaped')
  assert.equal(page.status, 200)
  assert.ok(page.html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.doesNotMatch(page.html, /<img src=x onerror|<script>alert\(2\)/)
  // Stored URLs that are not HTTPS, site-relative or mail links are rendered inert;
  // an ordinary HTTPS link still renders as a link.
  const record = (url, tag) => ({ type: 'stories', slug: 'authz-escaped', title: 'Link story', summary: 's', body: 'b', image: 'cohort', url, tag, published: true })
  for (const unsafe of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', '//evil.example/x', 'https://evil.example/"><script>alert(1)</script>']) {
    await write((tx) => tx.set('content', 'stories/authz-escaped', record(unsafe, 'Test'), 'editor'))
    const html = (await get('/stories/authz-escaped')).html
    assert.ok(html.includes('<span class="btn outline">Visit source</span>'), unsafe)
    assert.doesNotMatch(html, /href="javascript:|href="data:|href="\/\/evil\.example|<script>alert\(1\)<\/script>/, unsafe)
  }
  await write((tx) => tx.set('content', 'stories/authz-escaped', record('https://example.test/repo', 'Test'), 'editor'))
  assert.match((await get('/stories/authz-escaped')).html, /<a class="btn outline" href="https:\/\/example\.test\/repo">Visit source/)
  // A record without a tag does not print "undefined" in its heading.
  await write((tx) => tx.set('content', 'stories/authz-escaped', record('', undefined), 'editor'))
  assert.doesNotMatch((await get('/stories/authz-escaped')).html, /undefined/)
})
