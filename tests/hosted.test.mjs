import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
const env = process.env
import { isolatedDatabase, resetDatabase } from './helpers/database.mjs'
const pg = isolatedDatabase()
if (pg) await resetDatabase(pg)
Object.assign(env, {
  NODE_ENV: 'test',
  DATABASE_URL: pg,
  ADMIN_EMAIL: 'staff-hosted@example.test',
  AI4BD_ENABLE_INDEXING: 'true',
  VERCEL_ENV: 'preview',
  DEMO_DATA: 'true',
  VERCEL: '',
  MAIL_FROM: 'AI4BD <test@example.test>',
  RESEND_API_KEY: 'mocked-in-this-test',
  AI4BD_SITE_URL: 'https://example.test',
  CRON_SECRET: 'test-cron-secret',
  AI4BD_TEST_LOGS: '1',
})
const { default: handler } = await import('../api/site.js')
const { cfg, practice, close, write, hash, database } = await import('../src/db.mjs')
const server = createServer(handler)
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const address = 'http://127.0.0.1:' + server.address().port
const nativeFetch = globalThis.fetch
const captured = []
globalThis.fetch = async (url, o) => {
  if (url === 'https://api.resend.com/emails') {
    captured.push(JSON.parse(o.body))
    return Response.json({ id: 'mock-delivery' })
  }
  throw new Error('Unexpected outbound request')
}
const action = (data, cookie = '') =>
  nativeFetch(address + '/api/site?__route=actions', {
    method: 'POST',
    headers: { 'X-AI4BD': '1', 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(data),
  })
// Administrators enrol an authenticator app before their session is trusted.
const { codeAt, decodeSecret, currentStep } = await import('../src/totp.mjs')
const enrolMfa = async (cookie) => {
  const setup = await (await action({ action: 'lab.mfaSetup' }, cookie)).json()
  const done = await action({ action: 'lab.mfaConfirm', code: codeAt(decodeSecret(setup.secret), currentStep()) }, cookie)
  const body = await done.text()
  assert.equal(done.status, 200, body)
  return JSON.parse(body).recoveryCodes
}
let recoveryCodes = []
after(async () => {
  globalThis.fetch = nativeFetch
  await new Promise((r) => server.close(r))
  await close()
})
test('Hosted endpoint disables practice intakes, local codes and preview indexing', async () => {
  assert.equal(practice, false)
  assert.equal(cfg.demo, false)
  assert.equal(cfg.index, false)
  const r = await nativeFetch(address + '/api/site?__route=apply')
  assert.equal(r.status, 200)
  const html = await r.text()
  assert.match(html, /Next intake to be announced/)
  assert.doesNotMatch(html, /Practice intake|demo-research-lab/)
  const email = 'staff-hosted@example.test'
  const request = await action({ action: 'code',intent:'recovery', email })
  const data = await request.json()
  assert.equal(data.devCode, undefined)
  if (!pg) {
    assert.equal(request.status, 503)
    assert.equal(captured.length, 0)
    return
  }
  assert.ok(data.challenge)
  const code = captured.at(-1).text.match(/\b[0-9]{8}\b/)[0]
  const verify = await action({
    action: 'verify',
    email,
    challenge: data.challenge, newPassword:'hosted test recovery pass',confirmPassword:'hosted test recovery pass',
    code,
  })
  assert.equal(verify.status, 200)
  const login=await action({action:'password',identifier:email,password:'hosted test recovery pass'})
  assert.equal(captured.length,1)
  assert.match(
    login.headers.get('set-cookie'),
    /HttpOnly; SameSite=Lax; Max-Age=604800; Secure/,
  )
  const adminCookie = login.headers.get('set-cookie').split(';')[0]
  // The recovered administrator session is restricted until a second factor is enrolled.
  const gated = await nativeFetch(address + '/api/site?__route=admin&tab=content', { headers: { cookie: adminCookie }, redirect: 'manual' })
  assert.equal(gated.status, 303)
  assert.match(gated.headers.get('location'), /\/account\/security\?mfa=1/)
  recoveryCodes = await enrolMfa(adminCookie)
  assert.equal(recoveryCodes.length, 8)
  const r2 = await nativeFetch(address + '/api/site?__route=admin&tab=content', { headers: { cookie: adminCookie } })
  assert.match(await r2.text(), /Create entry/)
})
test('Missing sender configuration only disables recovery', () => {
  const r = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import {canSign,canRecover,practice,cfg} from './src/db.mjs'; if(!canSign||canRecover||practice||cfg.demo)process.exit(1)",
    ],
    {
      env: {
        ...env,
        AI4BD_HOSTED: '1',
        DATABASE_URL: 'postgres://test@127.0.0.1:5432/test',
        NEON_AUTH_BASE_URL:'', MAIL_FROM: '',
        RESEND_API_KEY: '',
      },
    },
  )
  assert.equal(r.status, 0)
})
test('Hosted health probe reflects storage and never returns identities or secrets', async()=>{
  const response=await nativeFetch(address+'/api/site?__route=health/ready')
  const result=await response.json()
  assert.equal(response.status,pg?200:503)
  assert.equal(result.storage,pg?'connected':'missing')
  assert.equal(result.authentication,pg?'configured':'unavailable')
  assert.equal(result.schema,pg?'current':'missing')
  assert.equal(result.schemaVersion,1)
  assert.equal(result.assistant,'disabled')
  // A built checkout reports the 7-character commit; an unbuilt one reports null.
  assert.ok(result.release===null||/^[a-f0-9]{7}$/.test(result.release))
  // Required settings that are absent are named, never valued.
  assert.deepEqual(result.missing,pg?[]:['DATABASE_URL'])
  assert.doesNotMatch(JSON.stringify(result),/postgres:|example\.test|mocked-in-this-test|test-cron-secret|@/)
})
test('Liveness answers without storage and carries no configuration', async()=>{
  const response=await nativeFetch(address+'/api/site?__route=health/live')
  assert.equal(response.status,200)
  assert.deepEqual(Object.keys(await response.json()).sort(),['ok','release'])
  assert.equal(response.headers.get('cache-control'),'private, no-store')
})
test('A hosted site without storage says so instead of presenting empty lists as current', async()=>{
  for (const [route, text] of [['/apply','temporarily unavailable'],['/bn/apply','সাময়িকভাবে অনুপলব্ধ']]) {
    const html=await (await nativeFetch(address+'/api/site?__route='+route.slice(1))).text()
    assert.equal(html.includes('role="status"'),!pg,route)
    assert.equal(html.includes(text),!pg,route)
    assert.match(html,/info@ai4bd\.org/)
  }
})
test('The cron worker refuses requests without the configured secret', async()=>{
  const url=address+'/api/site?__route=api/cron'
  const denied=await nativeFetch(url,{headers:{authorization:'Bearer wrong-secret'}})
  assert.equal(denied.status,403)
  const none=await nativeFetch(url)
  assert.equal(none.status,403)
  const allowed=await nativeFetch(url,{headers:{authorization:'Bearer test-cron-secret'}})
  assert.equal(allowed.status,pg?200:503)
})
test('Request logs are structured, correlated and free of credentials', async()=>{
  const lines=[],original={log:console.log,error:console.error,warn:console.warn}
  for (const k of ['log','error','warn']) console[k]=(line)=>lines.push(String(line))
  try {
    const live=await nativeFetch(address+'/api/site?__route=health/live')
    const requestId=live.headers.get('x-request-id')
    assert.match(requestId,/^[a-f0-9-]{36}$/)
    // Without storage the action fails safely (503); with storage a wrong password is refused (401).
    const denied=await action({action:'password',identifier:'staff-hosted@example.test',password:'a-wrong-password-value'})
    assert.equal(denied.status,pg?401:503)
    await new Promise((r)=>setImmediate(r))
    const events=lines.map((line)=>JSON.parse(line))
    const completed=events.find((e)=>e.event==='request'&&e.requestId===requestId)
    assert.equal(completed.route,'/health/live')
    assert.equal(completed.status,200)
    assert.equal(typeof completed.ms,'number')
    if (pg) assert.ok(events.some((e)=>e.event==='access_denied'&&e.action==='password'&&e.signedIn===false))
    assert.ok(events.some((e)=>e.level==='info'&&e.event==='request'))
    // Logs never carry submitted secrets, session cookies or mailbox addresses.
    for (const line of lines) assert.doesNotMatch(line,/a-wrong-password-value|ai4bd=[a-f0-9]{64}|staff-hosted@example\.test/)
  } finally {
    Object.assign(console,original)
  }
})
test('Vercel Postgres aliases work and invalid configuration never enables local fallback',()=>{
  for (const [url,expected] of [['postgresql://sample:fake@db.example.test/app',true],['bad-url',false]]) {
    const child=spawnSync(process.execPath,['--input-type=module','-e',
      "import {canSign,practice,enabled} from './src/db.mjs';console.log(JSON.stringify([canSign,practice,enabled]))"],
      {env:{...env,VERCEL:'1',DATABASE_URL:'',POSTGRES_URL:url,MAIL_FROM:'',RESEND_API_KEY:'',
      NEON_AUTH_BASE_URL:'https://auth.example.test/neondb/auth',AI4BD_SITE_URL:'https://example.test'}})
    assert.deepEqual(JSON.parse(child.stdout),[expected,false,expected])
  }
})

test('Hosted accounts must verify their email with a single-use code before applying (PostgreSQL)', async () => {
  if (!pg) return
  const post=(cookie,data)=>nativeFetch(address+'/api/site?__route=actions',{method:'POST',
    headers:{'X-AI4BD':'1','Content-Type':'application/json',cookie},body:JSON.stringify(data)})
  const page=async(cookie,route)=>(await nativeFetch(address+'/api/site?__route='+route,{headers:{cookie}})).text()
  // The administrator from the first test opens an intake.
  const admin=await action({action:'password',identifier:'staff-hosted@example.test',password:'hosted test recovery pass'})
  const adminCookie=admin.headers.get('set-cookie').split(';')[0]
  // Enrolled in the previous test, the administrator now needs the second factor to sign in.
  // The enrolment code belongs to a step that is already used, so a recovery code completes this sign-in.
  const signedIn=await post(adminCookie,{action:'mfa',code:recoveryCodes[0]})
  assert.equal(signedIn.status,200,await signedIn.text())
  const full=signedIn.headers.get('set-cookie').split(';')[0]
  const cohort=await post(full,{action:'cohort',id:'pilot-2030',title:'Pilot intake',description:'Verification test intake',
    tracks:['ai-ml'],start:'2026-01-01T00:00:00Z',end:'2099-01-01T00:00:00Z',capacity:5,published:'yes'})
  assert.equal(cohort.status,200,await cohort.text())
  // Public registration stays closed on PostgreSQL deployments as well.
  const email='student-hosted@example.test',password='a-long-student-password'
  const registered=await action({action:'register',workspace:'student',email,password,confirmPassword:password,
    name:'Test Student',phone:'+8801712345678',country:'Bangladesh',username:''})
  assert.equal(registered.status,403,(await registered.text())+'')
  assert.equal(await (await database()).read.get('account',hash(email)),null,'a refused registration writes nothing')
  // An account whose address is not yet confirmed, created outside the public form, must verify it before applying.
  const {encode}=await import('../src/identity.mjs')
  await write(async db=>{
    await db.set('account',hash(email),{createdAt:Date.now()},email)
    await db.set('credential',hash(email),await encode(password),email)
  })
  const login=await action({action:'password',identifier:email,password})
  assert.equal(login.status,200,await login.text())
  const cookie=login.headers.get('set-cookie').split(';')[0]
  const application={action:'apply',cohort:'pilot-2030',track:'ai-ml',second:'',third:'',name:'Test Student',school:'Test University',
    skills:'Python',statement:'I want to learn.',hours:'10',consent:'yes',mode:'submit'}
  const blocked=await post(cookie,application)
  assert.equal(blocked.status,403)
  assert.match((await blocked.json()).message,/Verify your email/)
  assert.match(await page(cookie,'dashboard'),/verify-note/)
  const security=await page(cookie,'account/security')
  assert.match(security,/data-action="code"/)
  assert.match(security,/name="intent" value="verification"/)
  // Request a code, confirm it, then the same code cannot be reused.
  const sent=await post(cookie,{action:'code',intent:'verification'})
  const sentBody=await sent.text()
  assert.equal(sent.status,200,sentBody)
  const challenge=JSON.parse(sentBody).challenge
  const mail=captured.at(-1).text
  assert.match(mail,/verification code/i)
  const code=mail.match(/\b[0-9]{8}\b/)[0]
  const confirmed=await post(cookie,{action:'verify',intent:'verification',challenge,code,next:'/dashboard'})
  const confirmedBody=await confirmed.text()
  assert.equal(confirmed.status,200,confirmedBody)
  assert.equal(JSON.parse(confirmedBody).verified,true)
  const replay=await post(cookie,{action:'verify',intent:'verification',challenge,code})
  assert.equal(replay.status,401)
  assert.doesNotMatch(await page(cookie,'dashboard'),/verify-note/)
  assert.match(await page(cookie,'account/security'),/data-verified|Verified/)
  assert.doesNotMatch(await page(cookie,'account/security'),/data-action="code"/)
  // With a verified address the application is accepted exactly once.
  const accepted=await post(cookie,application)
  const acceptedBody=await accepted.text()
  assert.equal(accepted.status,200,acceptedBody)
  assert.ok(JSON.parse(acceptedBody).ref)
})
