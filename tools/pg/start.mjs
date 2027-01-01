// Local-only PostgreSQL for integration tests and profiling.
// Runs a real PostgreSQL as the unprivileged sandbox user (no root, no Docker).
// Usage: node start.mjs [port]   (keeps running until SIGTERM/SIGINT)
import EmbeddedPostgres from 'embedded-postgres'
import { rmSync } from 'node:fs'
const port = Number(process.argv[2] || 5433)
const databaseDir = process.env.PG_DATA || '/tmp/ai4bd-pg/data'
if (!process.env.PG_KEEP) rmSync(databaseDir, { recursive: true, force: true })
const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'test',
  password: '',
  port,
  persistent: false,
  initdbFlags: ['--auth=trust', '--no-locale', '--encoding=UTF8'],
  postgresFlags: ['-c', 'max_connections=50', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off'],
  onLog: () => {},
  onError: (m) => console.error('[pg]', m),
})
await pg.initialise()
await pg.start()
try { await pg.createDatabase('postgres') } catch (e) { /* already exists */ }
console.log('READY postgres://test@127.0.0.1:' + port + '/postgres')
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => { await pg.stop(); process.exit(0) })
