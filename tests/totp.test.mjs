import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codeAt, decodeSecret, generateSecret, matchingStep, currentStep, uri } from '../src/totp.mjs'

// RFC 6238 test vectors for SHA-1 with the ASCII secret "12345678901234567890".
const secret = Buffer.from('12345678901234567890')
const vectors = [
  [59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
  [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130'],
]
test('TOTP codes match the RFC 6238 vectors and the base32 secret round-trips', () => {
  for (const [seconds, expected] of vectors)
    assert.equal(codeAt(secret, Math.floor(seconds / 30), 8), expected, 'T=' + seconds)
  assert.equal(decodeSecret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ').toString(), '12345678901234567890')
  assert.equal(decodeSecret('not a secret!'), null)
  assert.equal(decodeSecret('AB'), null, 'secrets shorter than 10 bytes are rejected')
  const generated = generateSecret()
  assert.match(generated, /^[A-Z2-7]{32}$/)
  assert.equal(decodeSecret(generated).length, 20)
  assert.match(uri(generated, 'info@example.test'), /^otpauth:\/\/totp\/AI4BD%3Ainfo%40example\.test\?secret=[A-Z2-7]{32}&issuer=AI4BD&algorithm=SHA1&digits=6&period=30$/)
})
test('A code is accepted for the current or an adjacent step only, and only once per step', () => {
  // Stored secrets are base32 text; the vectors use the same key.
  const base32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', now = 1111111111000 // T = 1111111111 seconds
  assert.equal(matchingStep(base32, '050471', now), Math.floor(1111111111 / 30))
  assert.equal(matchingStep(base32, '050471', now + 30000), Math.floor(1111111111 / 30), 'one step of clock drift is tolerated')
  assert.equal(matchingStep(base32, '050471', now + 90000), -1, 'older codes are refused')
  assert.equal(matchingStep(base32, '123456', now), -1)
  assert.equal(matchingStep(base32, '50471', now), -1, 'six digits are required')
  assert.equal(matchingStep(base32, '', now), -1)
  assert.equal(currentStep(now), Math.floor(1111111111 / 30))
})
