// Local benchmark: page views concurrent with member writes (profile saves).
// usage: node bench-views.mjs <repo-dir> <views> <writes>
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [dir, viewsArg, writesArg] = process.argv.slice(2)
const views = Number(viewsArg), writes = Number(writesArg)
const who = 'bench-' + Date.now() + '@example.test'
const password = 'bench fixture password'
const env = {
  ...process.env,
  DATABASE_URL: 'postgres://test@127.0.0.1:5433/postgres', VERCEL: '', MAIL_FROM: '', RESEND_API_KEY: '',
  NODE_ENV: 'test', DEMO_DATA: 'true', AI4BD_SITE_URL: 'https://example.test', ADMIN_EMAIL: 'ops@example.test',
  DB_FILE: join(mkdtempSync(join(tmpdir(), 'bench-')), 'x.db'), BENCH_WHO: who,
}
const code = `
const { default: handler } = await import('${dir}/src/server.mjs')
const { hash, write } = await import('${dir}/src/db.mjs')
await write((db) => db.set('account', hash(process.env.BENCH_WHO), { verifiedAt: Date.now() }, process.env.BENCH_WHO))
const { createServer } = await import('node:http')
const server = createServer(handler); server.listen(0, '127.0.0.1', () => console.log('PORT ' + server.address().port))`
const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
child.stderr.on('data', (d) => console.error('server:', String(d).slice(0, 300)))
const port = await new Promise((resolve, reject) => {
  child.stdout.on('data', (d) => { const m = String(d).match(/PORT (\d+)/); if (m) resolve(m[1]) })
  child.on('exit', (c) => reject(new Error('server exited ' + c)))
  setTimeout(() => reject(new Error('server start timeout')), 20000)
})
const finish = (code) => { try { process.kill(-child.pid, 'SIGKILL') } catch {} process.exit(code) }
process.on('exit', () => { try { process.kill(-child.pid, 'SIGKILL') } catch {} })
const base = 'http://127.0.0.1:' + port
const post = (body, cookie) => fetch(base + '/actions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AI4BD': '1', cookie, origin: base }, body: JSON.stringify(body) })
try {
  const c = await (await post({ action: 'code', email: who, intent: 'recovery' })).json()
  const verified = await post({ action: 'verify', email: who, challenge: c.challenge, code: c.devCode, newPassword: password, confirmPassword: password })
  if (verified.status !== 200) throw new Error('verify ' + verified.status + ' ' + await verified.text())
  const signedIn = await post({ action: 'password', identifier: who, password })
  const cookie = signedIn.headers.get('set-cookie').split(';')[0]
  const save = (i) => post({ action: 'profile', name: 'Bench', bio: 'Benchmark revision ' + i, url: '', share: 'no' }, cookie)
  for (let i = 0; i < 5; i++) { await fetch(base + '/programs/ai-ml'); await save(i) }
  const started = performance.now(), latencies = []
  const view = async () => { const t = performance.now(); const r = await fetch(base + '/programs/ai-product'); await r.text(); if (r.status !== 200) throw new Error('view ' + r.status); latencies.push(performance.now() - t) }
  const write = async (i) => { const r = await save(i); if (r.status !== 200) throw new Error('write ' + r.status + ' ' + await r.text()) }
  const outcome = await Promise.allSettled([...Array.from({ length: views }, view), ...Array.from({ length: writes }, (u, i) => write(i))])
  const failed = outcome.filter((o) => o.status === 'rejected')
  if (failed.length) throw new Error(failed.length + ' failed; first: ' + String(failed[0].reason).slice(0, 200))
  const ms = performance.now() - started
  latencies.sort((a, b) => a - b)
  const p = (q) => latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * q))].toFixed(0) : '-'
  console.log(JSON.stringify({ tree: dir, views, writes, seconds: (ms / 1000).toFixed(2), perSecond: ((views + writes) / (ms / 1000)).toFixed(1), viewP50: p(0.5), viewP95: p(0.95), viewMax: latencies.length ? latencies.at(-1).toFixed(0) : '-' }))
  finish(0)
} catch (error) {
  console.log('FAILED', error.message)
  finish(1)
}
