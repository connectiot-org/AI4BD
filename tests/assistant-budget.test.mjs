import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The assistant is optional and calls an external provider. Its failures are
// reported as failures (never as fabricated answers), its usage is logged
// without prompt content, and a site-wide daily budget bounds the provider bill.
test('Assistant failures are reported honestly, logged without prompts, and bounded by a daily budget', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai4bd-tutor-budget-'))
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: '', VERCEL: '', AI4BD_HOSTED: '', MAIL_FROM: '', RESEND_API_KEY: '',
    ADMIN_EMAIL: 'ops@example.test', DB_FILE: join(dir, 'test.db'), AI4BD_AI_ENDPOINT: 'https://example.invalid/chat',
    AI4BD_AI_KEY: 'offline-test-only', AI4BD_AI_MODEL: 'offline-example', AI4BD_AI_DAILY_LIMIT: '4', AI4BD_TEST_LOGS: '1',
  })
  const { write, close, database } = await import('../src/db.mjs')
  const { perform } = await import('../src/actions.mjs')
  const { assistantState } = await import('../src/assistant.mjs')
  const { read } = await database()
  const original = { fetch: globalThis.fetch, log: console.log, error: console.error }
  const lines = []
  console.log = console.error = (line) => lines.push(String(line))
  let mode = 'ok', calls = 0
  globalThis.fetch = async () => {
    calls++
    if (mode === 'network') throw new TypeError('fetch failed')
    return mode === 'error' ? Response.json({ error: 'upstream' }, { status: 500 }) : Response.json({ choices: [{ message: { content: 'A reviewed draft.' } }] })
  }
  const user = 'student@example.test'
  const form = { action: 'assist.lesson', eid: 'entry', lesson: 'one', consent: 'yes', prompt: 'Explain the secret example.' }
  const failure = async (expected, pattern) => {
    await assert.rejects(perform(form, { user, db: read }), (error) => error.status === expected && pattern.test(error.message))
  }
  try {
    assert.equal(assistantState(), 'enabled')
    await write(async (db) => {
      await db.set('release', 'cid-1', { lessons: [{ id: 'one', body: 'Topic example' }] }, 'cid')
      await db.set('enrol', 'entry', { release: 'cid-1', name: 'PRIVATE' }, user)
    })
    const counts = async (event) => (await read.list('counts')).reduce((n, row) => n + (row[event] || 0), 0)
    // A provider error is a 502 with a failure record; it is never shown as an answer.
    mode = 'error'
    await failure(502, /Assistant unavailable/)
    assert.equal(await counts('assistant_failure'), 1)
    assert.equal(await counts('assistant_reply'), 0)
    // A network failure is a 503 and is logged as unreachable.
    mode = 'network'
    await failure(503, /Assistant unavailable/)
    assert.equal(await counts('assistant_failure'), 2)
    assert.ok(lines.some((l) => /assistant_request/.test(l) && /unreachable/.test(l)))
    assert.ok(lines.some((l) => /assistant_request/.test(l) && /provider_error/.test(l) && /"status":500/.test(l)))
    // Every request sent to the provider (success or failure) consumes the daily budget of four;
    // the next request is refused before any provider call.
    mode = 'ok'
    const before = calls
    assert.match((await perform(form, { user, db: read })).message, /A reviewed draft/)
    assert.match((await perform(form, { user, db: read })).message, /A reviewed draft/)
    assert.equal(calls - before, 2)
    await assert.rejects(perform(form, { user, db: read }), (error) => error.status === 429)
    assert.equal(calls - before, 2, 'no provider call once the budget is spent')
    assert.equal(calls, 4, 'total provider calls')
    assert.equal(await counts('assistant_reply'), 2)
    // Logs carry outcomes and timings only: no prompt text, keys or mailbox addresses.
    for (const line of lines) assert.doesNotMatch(line, /secret example|offline-test-only|student@example|Topic example/)
    assert.ok(lines.some((l) => /assistant_request/.test(l) && /"outcome":"ok"/.test(l) && /"ms":\d+/.test(l)))
  } finally {
    globalThis.fetch = original.fetch
    console.log = original.log
    console.error = original.error
    await close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('A partially configured assistant is reported as misconfigured, not silently disabled', async () => {
  const { spawnSync } = await import('node:child_process')
  for (const [vars, expected] of [
    [{}, 'disabled'],
    [{ AI4BD_AI_ENDPOINT: 'https://example.invalid/chat', AI4BD_AI_MODEL: 'm' }, 'misconfigured'],
    [{ AI4BD_AI_ENDPOINT: 'http://insecure.invalid/chat', AI4BD_AI_MODEL: 'm', AI4BD_AI_KEY: 'k' }, 'misconfigured'],
    [{ AI4BD_AI_ENDPOINT: 'not a url', AI4BD_AI_MODEL: 'm', AI4BD_AI_KEY: 'k' }, 'misconfigured'],
    [{ AI4BD_AI_ENDPOINT: 'https://example.invalid/chat', AI4BD_AI_MODEL: 'm', AI4BD_AI_KEY: 'k' }, 'enabled'],
  ]) {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import {assistantState} from './src/assistant.mjs';console.log(assistantState())"],
      { env: { ...process.env, AI4BD_AI_ENDPOINT: '', AI4BD_AI_MODEL: '', AI4BD_AI_KEY: '', ...vars } })
    assert.equal(String(child.stdout).trim(), expected, JSON.stringify(vars) + child.stderr)
  }
})
