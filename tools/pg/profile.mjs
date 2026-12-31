// Local profiling of AI4BD database behaviour against the embedded PostgreSQL.
// Usage: node profile.mjs <contentRecords> [latencyMs]
//   contentRecords: number of 'content' rows to seed before measuring
//   latencyMs: optional artificial one-way network delay via a TCP proxy (models a remote database)
import postgres from 'postgres'
import { createServer, connect } from 'node:net'
import { randomBytes } from 'node:crypto'

const target = Number(process.argv[2] || 2000)
const latency = Number(process.argv[3] || 0)
const base = 'postgres://test@127.0.0.1:5433/postgres'
const pct = (xs, p) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]
const stats = (xs) => ({ n: xs.length, p50: pct(xs, .5).toFixed(1), p95: pct(xs, .95).toFixed(1), max: xs.length ? Math.max(...xs).toFixed(1) : '0' })

let url = base
if (latency) {
  // Delay every chunk by latencyMs in each direction (~1 RTT per query round trip).
  const pump = (from, to) => from.on('data', (d) => setTimeout(() => { if (!to.destroyed) to.write(d) }, latency))
  const proxy = createServer((client) => {
    const upstream = connect(5433, '127.0.0.1')
    pump(client, upstream); pump(upstream, client)
    client.on('close', () => upstream.destroy()); upstream.on('close', () => client.destroy())
    client.on('error', () => upstream.destroy()); upstream.on('error', () => client.destroy())
  })
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r))
  url = 'postgres://test@127.0.0.1:' + proxy.address().port + '/postgres'
}

const admin = postgres(base, { max: 1, onnotice: () => {} })
await admin.unsafe('DROP SCHEMA IF EXISTS public CASCADE'); await admin.unsafe('CREATE SCHEMA public')
await admin.end({ timeout: 1 })

process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = url
process.env.AI4BD_HOSTED = ''; process.env.VERCEL = ''
process.env.DEMO_DATA = 'false'
const { database, close, write } = await import('../../src/db.mjs')
const { catalog } = await import('../../src/catalog.mjs')
const { read } = await database()

// Seed 'content' rows of realistic size (~1.5 KB each).
const chunk = []
for (let i = 0; i < target; i++)
  chunk.push({ kind: 'content', id: 'stories/seed-' + i, owner: 'editor@example.test', body: JSON.stringify({ title: 'Story ' + i, summary: 'x'.repeat(300), body: 'y'.repeat(1000), published: true, type: 'stories', slug: 'seed-' + i }), changed: Date.now() - i })
const seed = postgres(url, { max: 1, onnotice: () => {} })
for (let i = 0; i < chunk.length; i += 500)
  await seed`INSERT INTO ai4bd_records ${seed(chunk.slice(i, i + 500), 'kind', 'id', 'owner', 'body', 'changed')}`
await seed.end({ timeout: 1 })

const timed = async (fn) => { const t = performance.now(); await fn(); return performance.now() - t }

// 1) catalog() read cost: what every GET request pays.
const catTimes = []
for (let i = 0; i < 30; i++) catTimes.push(await timed(() => catalog(read)))
const size = JSON.stringify(await catalog(read)).length

// 2) Serialised writes through the application's global advisory lock (max 3 connections).
const runWrites = async (count, workers, fn) => {
  let next = 0
  const lat = []
  const t0 = performance.now()
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < count) { const i = next++; lat.push(await timed(() => fn(i))) }
  }))
  return { wall: performance.now() - t0, lat }
}
const lockFree = postgres(url, { max: 3, prepare: false, onnotice: () => {} })
const app = await runWrites(200, 20, () => write((tx) => tx.count('program_view')))
const noLock = await runWrites(200, 20, (i) => lockFree.begin(async (q) => { await q`INSERT INTO ai4bd_records VALUES ('counts',${'c' + i},'','{}',1)` }))
await lockFree.end({ timeout: 1 })

console.log(JSON.stringify({
  seededContentRows: target, latencyMsEachWay: latency, catalogBytes: size,
  catalogPerCall: stats(catTimes),
  appWrites200_globalLock: { ...stats(app.lat), perSecond: (200 / app.wall * 1000).toFixed(1) },
  controlWrites200_noLock: { ...stats(noLock.lat), perSecond: (200 / noLock.wall * 1000).toFixed(1) },
}, null, 2))
await close()
process.exit(0)
