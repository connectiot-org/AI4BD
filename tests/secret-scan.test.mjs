import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scanText, scanRepository, listFiles } from '../scripts/secret-scan.mjs'

// The scanner guards the release: it must catch each credential shape, ignore
// obvious placeholders, and work both inside and outside a git checkout.
// Fake credentials are assembled from parts so this file itself scans clean.
const fake = (...parts) => parts.join('')
const plantedGithubToken = fake('gh', 'p_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')

test('Secret scanner recognises each credential shape and ignores placeholders', () => {
  const live = [
    'key = "' + fake('-----BEGIN ', 'RSA PRIVATE KEY-----') + '"',
    'url = ' + fake('postgres://', 'app:S3cretPass@', 'db.example.test/app'),
    'token = ' + fake('re_', '9AbCDeFgHiJkLmNoPqRsTuvWx'),
    'token = ' + plantedGithubToken,
    'token = ' + fake('github_', 'pat_11ABCDEFG0aBcDeFgHiJkLmNoPq'),
    'id = ' + fake('AK', 'IAABCDEFGHIJKLMNOP'),
    'key = ' + fake('AI', 'zaSyA1234567890abcdefghijklmnopqrstuv'),
    'token = ' + fake('xox', 'b-123456789012-abcdef'),
    fake('CRON_', 'SECRET = "c9f1d2e3b4a5968778695a4b3c2d1e0f"'),
  ]
  const expected = ['private-key', 'database-url-with-password', 'resend-key', 'github-token', 'github-token',
    'aws-access-key', 'google-api-key', 'slack-token', 'assigned-setting']
  live.forEach((line, i) => {
    const hits = scanText(line)
    assert.equal(hits.length, 1, line + ' -> ' + JSON.stringify(hits))
    assert.equal(hits[0].rule, expected[i], line)
    assert.equal(hits[0].line, 1)
  })
  const placeholders = [
    'DATABASE_URL = postgres://test@127.0.0.1:5433/postgres',
    'RESEND_API_KEY = "mocked-in-this-test"',
    'CRON_SECRET: process.env.CRON_SECRET',
    'AI4BD_AI_KEY = "<your-key>"',
    'url = postgres://user:example-password@db.example.test/app',
  ]
  for (const line of placeholders) assert.equal(scanText(line).length, 0, line)
  const multi = scanText('const a = 1\nconst token = "' + plantedGithubToken + '"\n')
  assert.equal(multi.length, 1)
  assert.equal(multi[0].line, 2)
})

test('Secret scanner scans the working tree when git metadata is absent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai4bd-scan-'))
  try {
    mkdirSync(join(dir, 'lib'))
    mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(dir, 'clean.js'), 'export const ok = 1\n')
    writeFileSync(join(dir, 'lib', 'planted.mjs'), 'const token = "' + plantedGithubToken + '"\n')
    writeFileSync(join(dir, 'node_modules', 'pkg', 'index.js'), 'const token = "' + plantedGithubToken + '"\n')
    assert.deepEqual(listFiles(dir).sort(), ['clean.js', 'lib/planted.mjs'])
    const findings = scanRepository(dir)
    assert.equal(findings.length, 1)
    assert.equal(findings[0].rule, 'github-token')
    assert.equal(findings[0].file, 'lib/planted.mjs')
    assert.equal(findings[0].line, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Secret scanner lists the committed tree inside a checkout and finds nothing', () => {
  const files = listFiles()
  assert.ok(files.includes('package.json') && files.includes('scripts/secret-scan.mjs'))
  assert.deepEqual(scanRepository(), [])
})
