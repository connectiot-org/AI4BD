# Database Engineering and Migration

## Storage model

All application data is stored in one PostgreSQL table, `ai4bd_records(kind, id, owner, body, changed)`, with `PRIMARY KEY(kind, id)` and indexes on `(kind, owner, changed)` and `(kind, changed)`. `body` is a JSON document. Workspace signups additionally live in a partitioned table with a directory view. Locally, the same statements run on SQLite through `node:sqlite`, with dialect switches for JSON functions (`jsonb ->>` vs `json_extract`).

Every write goes through `write(fn)`, which opens a transaction and takes `pg_advisory_xact_lock(4563490)` first. This makes decisions such as "last seat", "one application per intake" and "seat not double-invited" correct across concurrent serverless instances, at the cost of serialising all writes (see the performance report).

## Schema migrations

- `migrate(repository, run, pg)` runs at start-up inside the locked transaction. It creates the table if absent, **validates the column shape** (`body, changed, id, kind, owner`) and refuses to touch a table with a different shape, then applies each pending step from an ordered list.
- Applied versions are recorded in the `schema/version` record (`{version, applied}`), not in a separate table, so no infrastructure object beyond the record table is needed.
- Steps must be idempotent and safe to re-run against a database created by an earlier release. Current steps:

| Version | Name | What it does |
| --- | --- | --- |
| 1 | record store, indexes and workspace directory | creates indexes; creates the partitioned signup table and directory view on PostgreSQL only (`to_regclass` guarded) |

- Readiness reports `schema: current | outdated | missing` and `schemaVersion`. A deployment running newer code against an older database reports `outdated` and is **not ready**.

Adding a migration: append `{ version: n, name, async up(run, pg) { … } }` to `migrations` in `src/db.mjs`, bump `schemaVersion`, and extend the migration test. Never edit an applied step.

## Migrating the existing production data

The working database belongs to the previous deployment (`ai4bd.vercel.app`, other Vercel account). Moving it to the team project is an **owner action**; nothing was exported or imported by this work.

1. Provision (or identify) the Neon project in the team that owns the Vercel project `ai4bd`. Choose the region closest to the function region (`lhr1` → Neon `aws-eu-west-1`), or change the function region to match the database.
2. Export the source: `pg_dump --no-owner --no-privileges -Fc -f ai4bd-<date>.dump <source-url>` (the owner holds the source credentials).
3. Import into the new database: `pg_restore --no-owner --no-privileges -d <target-url> ai4bd-<date>.dump`. The application's start-up validation will refuse to run against a table with an unexpected shape, so the restore must complete before the deployment is pointed at the new database.
4. Verify counts per kind against the source before switching:
   `SELECT kind, count(*) FROM ai4bd_records GROUP BY kind ORDER BY kind;`
5. Set `DATABASE_URL` in Vercel (Production and Preview) to the pooled connection string, deploy, and confirm `GET /health/ready` → `200` with `schema: "current"`.
6. Only then retire or redirect the old deployment (ISSUES REL-06).

No existing record is deleted by any migration step or by the application start-up. Cleanup only removes expired one-time codes, quotas and expired sessions.

## Backup and restore

See [RUNBOOK.md](RUNBOOK.md#backup-and-restore). In short: Neon's built-in protection (if enabled by the owner), a daily logical dump kept 30 days, and a quarterly restore drill into a scratch branch.

## Engineering changes in this branch

| Change | Reason | Evidence |
| --- | --- | --- |
| `count(event)` is one atomic upsert | counters were read-modify-write inside the global lock | 40 concurrent views counted exactly; mixed load +30 % throughput |
| Catalogue loaded lazily per action | ≈ 2.9 MB materialised on every request | simple writes 402/s → 584/s (local) |
| `listBy(kind, field, value)` | public pages loaded whole kinds to filter one value | capacity test across members; event page reads one event's bookings |

## Deferred database work

- `list()` default `LIMIT 100000` and unbounded reads in the learner portal and reminders (ISSUES DB-04).
- Per-aggregate or row-level locking instead of one global lock (ISSUES DB-05).
- Load test at 10,000 accounts / 100 concurrent users / 30 minutes on production-like infrastructure (ISSUES SEC-07).
