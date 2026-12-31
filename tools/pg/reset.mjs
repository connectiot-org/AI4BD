// Drop and recreate the public schema of the local test database (local only).
// Uses the application's own postgres driver so no extra dependency is needed.
import postgres from 'postgres'
const url = process.env.DATABASE_URL || 'postgres://test@127.0.0.1:5433/postgres'
check: {
  const u = new URL(url)
  if (u.hostname !== '127.0.0.1' || u.username !== 'test') throw new Error('Refusing to reset a non-local test database')
}
const sql = postgres(url, { max: 1, onnotice: () => {} })
await sql.unsafe('DROP SCHEMA public CASCADE')
await sql.unsafe('CREATE SCHEMA public')
await sql.end({ timeout: 1 })
console.log('Reset public schema on ' + url.replace(/\/\/[^@]*@/, '//***@'))
