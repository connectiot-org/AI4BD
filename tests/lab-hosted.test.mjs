import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

// A hosted deployment without database or storage configuration (the state the
// production deployment was found in) must refuse every private lab entry
// point instead of pretending to work, and must never open registration.
test('Hosted deployment without storage: registration stays closed and lab actions fail closed', async () => {
  Object.assign(process.env, { AI4BD_HOSTED: '1', DATABASE_URL: '', NODE_ENV: 'test', MAIL_FROM: '', RESEND_API_KEY: '', VERCEL_ENV: 'production', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' })
  const { default: handler } = await import('../src/server.mjs')
  const server = createServer(handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = 'http://127.0.0.1:' + server.address().port
  const post = async (body) => {
    const res = await fetch(base + '/actions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ai4bd': '1' }, body: JSON.stringify(body) })
    const text = await res.text()
    let data = {}
    try { data = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, data, text }
  }
  try {
    // Registration is refused before storage is consulted, so the policy holds even without a database.
    const register = await post({ action: 'register', workspace: 'student', name: 'Self Registered', email: 'self@example.test', phone: '+8801712345678', country: 'Bangladesh', password: 'A long enough passphrase', confirmPassword: 'A long enough passphrase', role: 'admin', verifiedAt: 1, next: '/admin' })
    assert.equal(register.status, 403)
    assert.match(register.data.message, /created by the administrator/)
    assert.equal((await post({ action: 'register', workspace: 'admin', name: 'X', email: 'x@example.test', password: 'A long enough passphrase', confirmPassword: 'A long enough passphrase', next: '/admin' })).status, 403)
    // No legacy route reaches a registration form or a workspace choice.
    for (const path of ['/signup', '/portals', '/bn/signup']) {
      const res = await fetch(base + path, { redirect: 'manual' })
      assert.equal(res.status, 308)
      assert.ok(res.headers.get('location').endsWith('/login'), path)
    }
    for (const path of ['/login', '/bn/login', '/signup']) {
      const page = await (await fetch(base + path)).text()
      assert.match(page, /<h1>(?:Research Lab Member Portal|রিসার্চ ল্যাব সদস্য পোর্টাল)<\/h1>/, path)
      assert.doesNotMatch(page, /data-action="register"|name="workspace"|Create (?:an |your )account/, path)
      assert.doesNotMatch(page, /SUPABASE|service_role|postgres(ql)?:\/\//i, path)
    }
    // Private pages lead to the single sign-in page; nothing is rendered from records that do not exist.
    for (const path of ['/dashboard', '/admin', '/lab/tasks', '/lab/reports', '/account/security'])
      assert.match(await (await fetch(base + path)).text(), /<h1>Research Lab Member Portal<\/h1>|<h1>রিসার্চ ল্যাব সদস্য পোর্টাল<\/h1>/, path)
    // Private files answer with a refusal, never with a redirect that could leak the reference.
    const file = await fetch(base + '/files/FILE-ABCDEFABCDEF')
    assert.ok([401, 403, 404, 503].includes(file.status), 'anonymous file request: ' + file.status)
    assert.equal((await file.text()).startsWith('<!doctype html>'), false)
    // Direct lab and authentication actions fail closed with an explicit error, never a simulated success.
    for (const body of [
      { action: 'lab.student', email: 'a@example.test', name: 'A', studentId: 'A-1' },
      { action: 'lab.profile', name: 'A' },
      { action: 'lab.task', student: 'a@example.test', title: 'T', deadline: '2099-01-01' },
      { action: 'lab.import', csv: 'email,name,studentId\na@example.test,A,A-1' },
      { action: 'lab.settings', reportDay: '1', reportTime: '10:00' },
      { action: 'password', identifier: 'a@example.test', password: 'A long enough passphrase' },
      { action: 'mfa', code: '123456' },
    ]) {
      const result = await post(body)
      assert.ok([401, 403, 503].includes(result.status), body.action + ': ' + result.text)
      assert.notEqual(result.data.ok, true, body.action + ' never reports success')
    }
    const upload = await fetch(base + '/files', { method: 'POST', headers: { 'x-ai4bd': '1', 'Content-Type': 'image/png', 'X-File-Purpose': 'photo' }, body: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
    assert.equal(upload.status, 401, 'uploads need a session')
    // Readiness reports the missing configuration without exposing any secret.
    const ready = await (await fetch(base + '/health/ready')).json()
    assert.equal(ready.ok, false)
    assert.equal(ready.storage, 'missing')
    assert.equal(ready.authentication, 'unavailable')
    assert.equal(ready.fileStorage, 'unavailable', 'private file storage is reported as unavailable, not simulated')
    assert.ok(ready.missing.includes('DATABASE_URL') && ready.missing.includes('ADMIN_EMAIL'))
    // Only variable names are listed, never values.
    assert.doesNotMatch(JSON.stringify(ready), /postgres(ql)?:\/\/|eyJ[A-Za-z0-9_-]{10,}|sk-|sbp_/)
    // The approved public homepage is still served.
    const home = await fetch(base + '/')
    assert.equal(home.status, 200)
    assert.match(await home.text(), /AI4BD/)
  } finally {
    server.close()
  }
})
