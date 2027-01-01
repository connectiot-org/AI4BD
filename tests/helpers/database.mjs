// Shared test-database setup. Suites run with `--test-concurrency=1`, so each
// file starts by resetting the local test schema when PostgreSQL mode is on:
//
//   AI4BD_TEST_PG=1 DATABASE_URL=postgres://test@127.0.0.1:5432/postgres npm test
//
// Without AI4BD_TEST_PG the suites use an isolated SQLite file and ignore any
// DATABASE_URL present on the host, so developer credentials never leak into tests.
import postgres from 'postgres'

const localTestDatabase = /^postgres(?:ql)?:\/\/test@127\.0\.0\.1:\d+\/postgres$/

export function isolatedDatabase(env = process.env) {
  const pg = env.AI4BD_TEST_PG === '1' ? env.DATABASE_URL || '' : ''
  if (!pg) return ''
  if (!localTestDatabase.test(pg))
    throw new Error('AI4BD_TEST_PG requires a local test database: postgres://test@127.0.0.1:<port>/postgres')
  return pg
}

// Drop and recreate the public schema of the local test database.
export async function resetDatabase(url, { log = () => {} } = {}) {
  if (!localTestDatabase.test(url)) throw new Error('Refusing to reset a non-local database')
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  try {
    await sql.unsafe('DROP SCHEMA public CASCADE')
    await sql.unsafe('CREATE SCHEMA public')
  } finally {
    await sql.end({ timeout: 1 })
  }
  log('Reset PostgreSQL schema for an isolated test run')
}
