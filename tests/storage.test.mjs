import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readdirSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Private file storage: type decided by the signature, the local practice
// adapter, and the Supabase Storage adapter exercised against a fake service.
const folder = mkdtempSync(join(tmpdir(), 'ai4bd-files-'))
Object.assign(process.env, { DB_FILE: join(folder, 'x.db'), VERCEL: '', AI4BD_HOSTED: '', NODE_ENV: 'test' })
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20, 1)])
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20, 2)])
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(10)])
const pdf = Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')
const local = await import('../src/storage.mjs')
after(() => rmSync(folder, { recursive: true, force: true }))

test('File type comes from the signature; mismatches, oversize and empty files are refused', () => {
  assert.deepEqual({ type: local.inspect('photo.PNG', png).type, ext: local.inspect('photo.PNG', png).ext }, { type: 'image/png', ext: 'png' })
  assert.equal(local.inspect('a.jpg', jpeg, 'image/jpeg').type, 'image/jpeg')
  assert.equal(local.inspect('a.webp', webp).type, 'image/webp')
  assert.equal(local.inspect('paper.pdf', pdf, 'application/pdf').type, 'application/pdf')
  assert.throws(() => local.inspect('a.png', pdf, 'image/png'), /does not match its type/)
  assert.throws(() => local.inspect('a.png', png, 'image/jpeg'), /does not match its type/)
  assert.throws(() => local.inspect('a.exe', Buffer.from('MZ\x90\x00')), /JPEG, PNG or WebP/)
  assert.throws(() => local.inspect('a.png', Buffer.alloc(0)), /empty/)
  assert.throws(() => local.inspect('big.jpg', Buffer.concat([jpeg, Buffer.alloc(2 * 1024 * 1024)])), /smaller than 2 MB/)
  assert.throws(() => local.inspect('big.pdf', Buffer.concat([pdf, Buffer.alloc(4 * 1024 * 1024)])), /smaller than 4 MB/)
  // Names are reduced to safe characters and never decide the extension.
  const meta = local.inspect('../../etc/passwd\x00.png', png)
  assert.equal(meta.name, 'etcpasswd.png')
  assert.equal(meta.size, png.length)
  assert.match(meta.sha256, /^[a-f0-9]{64}$/)
})
test('Local practice adapter stores and removes files beside the local database only', async () => {
  assert.equal(local.storageMode, 'local')
  assert.equal(await local.put('a'.repeat(32) + '.png', png, 'image/png'), 'local')
  assert.ok(existsSync(local.folder + '/' + 'a'.repeat(32) + '.png'))
  assert.equal((await local.get('a'.repeat(32) + '.png')).equals(png), true)
  await assert.rejects(local.get('b'.repeat(32) + '.png'), /not found/)
  await assert.rejects(local.put('../escape.png', png, 'image/png'), /Invalid file reference/)
  await local.remove('a'.repeat(32) + '.png')
  assert.equal(existsSync(local.folder + '/' + 'a'.repeat(32) + '.png'), false)
  await local.remove('a'.repeat(32) + '.png')
})
test('Supabase adapter: service role stays on the server, uploads are upserts and reads use short signed URLs', async () => {
  const calls = []
  const fake = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, upsert: req.headers['x-upsert'], type: req.headers['content-type'], body })
      if (req.method === 'POST' && req.url.endsWith('/object/sign/ai4bd-private/' + 'c'.repeat(32) + '.png'))
        return res.end(JSON.stringify({ signedURL: '/object/sign/ai4bd-private/' + 'c'.repeat(32) + '.png?token=signed-token' }))
      if (req.method === 'GET') { res.setHeader('content-type', 'image/png'); return res.end(png) }
      res.setHeader('content-type', 'application/json')
      res.end('{}')
    })
  })
  await new Promise((r) => fake.listen(0, '127.0.0.1', r))
  const origin = 'http://127.0.0.1:' + fake.address().port
  process.env.SUPABASE_URL = 'https://fakeproject.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key-0123456789abcdef'
  const storage = await import('../src/storage.mjs?supabase')
  // The module reads the environment at import time; a fresh copy sees the settings.
  const original = globalThis.fetch
  globalThis.fetch = (url, options) => original(String(url).replace('https://fakeproject.supabase.co', origin), options)
  try {
    assert.equal(storage.storageMode, 'supabase')
    assert.equal(storage.bucket, 'ai4bd-private')
    assert.equal(await storage.put('c'.repeat(32) + '.png', png, 'image/png'), 'supabase')
    assert.equal((await storage.get('c'.repeat(32) + '.png')).equals(png), true)
    await storage.remove('c'.repeat(32) + '.png')
    const [upload, sign, read, del] = calls
    assert.equal(upload.method, 'POST')
    assert.equal(upload.url, '/storage/v1/object/ai4bd-private/' + 'c'.repeat(32) + '.png')
    assert.equal(upload.auth, 'Bearer test-service-role-key-0123456789abcdef')
    assert.equal(upload.upsert, 'true')
    assert.equal(upload.type, 'image/png')
    assert.equal(sign.body, '{"expiresIn":30}', 'signed links expire after thirty seconds')
    assert.ok(!sign.url.includes('token'), 'the sign request carries no token')
    assert.ok(read.url.includes('token=signed-token'), 'the read uses the signed link')
    assert.equal(read.auth, undefined, 'signed links need no service role')
    assert.equal(del.method, 'DELETE')
    assert.equal(readdirSync(folder).includes('c'.repeat(32) + '.png'), false, 'nothing is written to the local disk')
  } finally {
    globalThis.fetch = original
    fake.close()
    delete process.env.SUPABASE_URL
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
  }
})
test('A hosted deployment without Supabase Storage refuses uploads instead of using the temporary filesystem', async () => {
  const { spawnSync } = await import('node:child_process')
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    "process.env.AI4BD_HOSTED='1';delete process.env.SUPABASE_URL;const s=await import('./src/storage.mjs');console.log(s.storageMode);try{await s.put('a'.repeat(32)+'.png',Buffer.alloc(9),'image/png')}catch(e){console.log(e.status)}"],
    { env: { ...process.env, SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' } })
  assert.equal(String(child.stdout).trim().split('\n').join(' '), 'unavailable 503', child.stderr)
})
