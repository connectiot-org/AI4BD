# Local PostgreSQL tools (optional)

A real PostgreSQL server for integration tests, profiling and benchmarks on a
developer machine, without Docker or root. Nothing here is used by the
application or by CI (CI uses the `postgres:17` service in
`.github/workflows/ci.yml`).

```bash
npm ci                      # inside this folder; downloads PostgreSQL binaries
npm start                   # embedded server on postgres://test@127.0.0.1:5433/postgres
```

Then, from the repository root:

```bash
AI4BD_TEST_PG=1 DATABASE_URL='postgres://test@127.0.0.1:5433/postgres' npm test   # full suite on PostgreSQL
bash tools/pg/run-one.sh tests/scale.test.mjs                                       # one file on a fresh schema
node tools/pg/profile.mjs                                                           # lock and catalogue profiling
node tools/pg/bench-views.mjs <repo-dir> 300 60                                      # mixed-load benchmark
```

`start.mjs` deletes and recreates its data directory (`/tmp/ai4bd-pg/data`, or
`PG_DATA`) on every start unless `PG_KEEP` is set; `reset.mjs` drops and recreates
the `public` schema. Both refuse anything except the local test database. Never
point them at a hosted database.
