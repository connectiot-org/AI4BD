import { mkdirSync, writeFileSync, readFileSync, unlinkSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname } from 'node:path'
import { cfg, check, live, HTTPError } from './db.mjs'

// Private file storage for profile photos, internship documents, certificates
// and research evidence. Two adapters behind one interface:
//   supabase  — Supabase Storage, private bucket, service role kept on the server.
//   local     — a folder next to the local database; used only for local practice
//               and tests. Hosted deployments never use the temporary filesystem.
// The type of every file is decided from its signature, never from its name or
// the browser's declared type.
const e = process.env
const projectUrl = (e.SUPABASE_URL || '').trim().replace(/\/+$/, '')
const serviceKey = (e.SUPABASE_SERVICE_ROLE_KEY || '').trim()
export const bucket = (e.SUPABASE_BUCKET || 'ai4bd-private').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 100)
export const storageMode = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(projectUrl) && serviceKey.length >= 20
  ? 'supabase'
  : live
    ? 'unavailable'
    : 'local'
export const folder = cfg.file + '.files'
export const maxBytes = 4 * 1024 * 1024 // below the hosting platform's request limit
export const signatures = [
  { type: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, max: 2 * 1024 * 1024 },
  { type: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), max: 2 * 1024 * 1024 },
  { type: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP', max: 2 * 1024 * 1024 },
  { type: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString() === '%PDF-', max: maxBytes },
]
export function inspect(name, bytes, declared = '') {
  check(Buffer.isBuffer(bytes) && bytes.length > 0, 'The file is empty.')
  check(bytes.length <= maxBytes, 'Files must be smaller than 4 MB.')
  const kind = signatures.find((s) => s.test(bytes.subarray(0, 16)))
  check(kind, 'Use a JPEG, PNG or WebP image or a PDF file.')
  check(bytes.length <= kind.max, kind.type.startsWith('image') ? 'Images must be smaller than 2 MB.' : 'Files must be smaller than 4 MB.')
  // The declared type, when sent, must agree with the signature.
  check(!declared || declared.split(';')[0].trim() === kind.type, 'The file content does not match its type.')
  const safe = String(name || 'file').normalize('NFKC').replace(/[^\w.\- ]+/g, '').replace(/^\.+/, '').trim().slice(0, 120)
  return { type: kind.type, ext: kind.ext, name: (safe || 'file') + (/\.\w{1,5}$/.test(safe) ? '' : '.' + kind.ext), size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}
const localPath = (key) => {
  check(/^[a-f0-9]{32}\.[a-z0-9]{1,5}$/.test(key), 'Invalid file reference.')
  return folder + '/' + key
}
async function supabase(method, route, body, headers = {}) {
  const response = await fetch(projectUrl + '/storage/v1/' + route, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + serviceKey, ...headers },
    body,
  })
  check(response.ok, 'File storage is unavailable. Try again later.', 502)
  return response
}
export async function put(key, bytes, type) {
  if (storageMode === 'local') {
    mkdirSync(dirname(localPath(key)), { recursive: true, mode: 0o700 })
    writeFileSync(localPath(key), bytes, { mode: 0o600 })
    return 'local'
  }
  check(storageMode === 'supabase', 'File storage is not configured. Contact the administrator.', 503)
  await supabase('POST', `object/${bucket}/${key}`, bytes, { 'Content-Type': type, 'x-upsert': 'true' })
  return 'supabase'
}
export async function remove(key) {
  if (storageMode === 'local') {
    if (existsSync(localPath(key))) unlinkSync(localPath(key))
    return
  }
  check(storageMode === 'supabase', 'File storage is not configured. Contact the administrator.', 503)
  await supabase('DELETE', `object/${bucket}/${key}`)
}
export async function get(key) {
  if (storageMode === 'local') {
    check(existsSync(localPath(key)), 'File not found.', 404)
    return readFileSync(localPath(key))
  }
  check(storageMode === 'supabase', 'File storage is not configured. Contact the administrator.', 503)
  // A signed URL is created on the server for a few seconds and fetched here, so
  // neither the service key nor a reusable link ever reaches the browser.
  const signed = await supabase('POST', `object/sign/${bucket}/${key}`, JSON.stringify({ expiresIn: 30 }), { 'Content-Type': 'application/json' })
  const { signedURL } = await signed.json()
  check(typeof signedURL === 'string' && signedURL.startsWith('/'), 'File storage is unavailable. Try again later.', 502)
  const response = await fetch(projectUrl + '/storage/v1' + signedURL, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  check(response.ok, 'File not found.', response.status === 404 ? 404 : 502)
  return Buffer.from(await response.arrayBuffer())
}
export function storageState() {
  return storageMode === 'supabase' ? 'supabase' : storageMode
}
export { HTTPError }
