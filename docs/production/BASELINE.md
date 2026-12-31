# AI4BD Production Baseline

| Item | Value |
| --- | --- |
| Repository | https://github.com/connectiot-org/AI4BD |
| Audited commit | `c11d9c75b1b70fc88f813e0d957dd55c4639f0fc` (30 December 2026) |
| Working branch | `release/production-hardening` on top of the audited commit — [pull request #1](https://github.com/connectiot-org/AI4BD/pull/1) |
| Application | Node.js 24 server-rendered site, version 3.0.0, single runtime dependency `postgres@3.4.7` |
| Hosting | Vercel serverless function `api/site.js`, Fluid compute, region `lhr1`, output directory `dist` |
| Current deployment | https://ai4bd-gamma.vercel.app/ — project `ai4bd` (prj_Xjo6MNGDMiYRDO8dWBj7dXmlw9wM), team `coonectiot`, built from `c11d9c7` |
| Previous deployment | https://ai4bd.vercel.app/ — a different Vercel account (`sakhawathossen04s-projects`), still serving |
| Organisation site | https://ai4bd.net/ |
| Local test databases | SQLite via `node:sqlite` and PostgreSQL 19.0 (embedded, port 5433); CI uses PostgreSQL 17 |

## What the audited commit does

- One Vercel function handles every route through `?__route=` rewrites and serves prerendered pages from `dist/`.
- All data lives in a generic table `ai4bd_records(kind, id, owner, body, changed)` plus a partitioned workspace-signup table. Every write transaction takes a global advisory lock `pg_advisory_xact_lock(4563490)`; the connection pool is `max: 3`.
- Accounts use scrypt password hashing, SHA-256 session tokens (7 days) and one-time recovery codes delivered by Resend or Neon Auth. Staff addresses assigned by an administrator must be claimed through recovery ("anti-takeover").
- Roles: administrator (the `ADMIN_EMAIL` account), director, editor, instructor, reviewer, mentor, partner, business manager, student. Authorisation is enforced in the action handler on the server.
- Content (programmes, intakes, stories, events, courses) is edited through staff actions and stored in the same record table.

## Observed state of the live deployment (read-only checks, 30 December 2026)

| Check | Result |
| --- | --- |
| `GET /health/ready` | `503` — `{"ok":false,"storage":"missing","authentication":"unavailable","passwordRecovery":"unavailable","emailNotifications":"in-app"}` |
| `GET /health/live` | `404` — no liveness endpoint existed |
| `GET /robots.txt` | `200` — `User-agent: * Disallow: /` |
| `GET /apply` | `200` — renders the page with no intakes, indistinguishable from a real "nothing open" state |
| Vercel project environment variables | none configured; no Neon integration attached |
| Node runtime in Vercel | project setting `26.x`, overridden to 24.x by `engines.node` |

Conclusion at baseline: the Gamma deployment has no database, no administrator, no email route and no cron secret. The previous deployment in the other account has a working database; the configuration for it was never migrated to the team project. Public pages therefore showed an empty catalogue as if it were current.

## Local verification at baseline (before this branch)

| Check | Result at `c11d9c7` |
| --- | --- |
| `npm run build` | passes |
| `npm test` (SQLite) | 50 tests pass |
| PostgreSQL run | not supported by the test harness |
| `npm audit` | 0 vulnerabilities |
| Secret scanning | none in place |
| CI workflow | none in the repository |
| `npm run check:live` | script assumed the retired `ai4bd.vercel.app` deployment and had no identity check |
| Readiness endpoint | reported storage/auth flags only; no schema version, no missing-variable names, no release identity |
| Browser / accessibility checks | none recorded |

## Profiling at baseline (local PostgreSQL, embedded, plus a latency-injecting TCP proxy)

| Measurement | Baseline |
| --- | --- |
| Catalogue materialisation (`catalog()` with 2,000 content rows) | ≈ 2.9 MB and ~11 ms per call; loaded on every action request |
| Writes with the global lock, 5 ms added latency per round trip | ≈ 18.7 writes/s with the lock versus ≈ 70/s without |
| Writes with the global lock, 25 ms added latency per round trip | ≈ 3.9 writes/s with the lock versus ≈ 15/s without |
| Page views of programme pages | each one opened a locked write transaction (read + write) |
| Public event page | loaded every booking row to count one event's attendees |

These numbers describe the design ceiling of the record store under one lock. They are the reason the Phase 4 work moved counters and reads off the lock; they are not production measurements.

## What this branch changed

See [ISSUES.md](ISSUES.md) for the item-by-item register with evidence, and [RELEASE_REPORT.md](RELEASE_REPORT.md) for the release decision.
