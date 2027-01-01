import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// Time-based one-time passwords (RFC 4226 / RFC 6238, SHA-1, 30-second steps,
// six digits) for administrator multi-factor authentication. No dependency.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const stepSeconds = 30
export function generateSecret() {
  const bytes = randomBytes(20)
  let bits = ''
  for (const b of bytes) bits += b.toString(2).padStart(8, '0')
  return bits.match(/.{5}/g).map((g) => alphabet[parseInt(g, 2)]).join('')
}
export function decodeSecret(secret) {
  const value = String(secret || '').toUpperCase().replace(/[\s-]/g, '')
  if (!/^[A-Z2-7]+$/.test(value)) return null
  let bits = ''
  for (const ch of value) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0')
  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return bytes.length >= 10 ? Buffer.from(bytes) : null
}
export function codeAt(secret, counter, digits = 6) {
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', secret).update(message).digest()
  const offset = digest[digest.length - 1] & 0xf
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3]
  return String(binary % 10 ** digits).padStart(digits, '0')
}
export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / stepSeconds)
// Returns the matching time step, or -1. One step of clock drift is tolerated.
export function matchingStep(secret, code, now = Date.now(), digits = 6) {
  const key = decodeSecret(secret)
  if (!key || !new RegExp(`^\\d{${digits}}$`).test(String(code || ''))) return -1
  const presented = Buffer.from(String(code))
  const step = currentStep(now)
  for (const candidate of [step - 1, step, step + 1]) {
    const expected = Buffer.from(codeAt(key, candidate, digits))
    if (expected.length === presented.length && timingSafeEqual(expected, presented)) return candidate
  }
  return -1
}
export function uri(secret, account, issuer = 'AI4BD') {
  const label = encodeURIComponent(issuer + ':' + account)
  return 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=' + encodeURIComponent(issuer) + '&algorithm=SHA1&digits=6&period=' + stepSeconds
}
