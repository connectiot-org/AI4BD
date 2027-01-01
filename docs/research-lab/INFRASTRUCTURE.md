# Research lab — infrastructure verification (Phase 1)

Verified on 2027-01-01 against the live services, before any implementation. Nothing in this document is assumed: every row states what was read and where.

## What was inspected

| Check | Result | Evidence |
| --- | --- | --- |
| Repository | `connectiot-org/AI4BD`, default branch `main` at `966cb47` (merge of PR #1, the production-hardening release) | `git ls-remote`, GitHub connector |
| Vercel project | `ai4bd` (`prj_Xjo6MNGDMiYRDO8dWBj7dXmlw9wM`), team `coonectiot`, **Hobby** plan, Fluid compute, region `lhr1` | Vercel connector `get_project`, `vercel.json` |
| Production deployment | State `READY` on `main@966cb47`; the hardened code is deployed | Vercel connector `list_deployments` |
| Environment variables | **None.** 0 variables, 0 sensitive variables in production, preview or development | Vercel connector `filter_project_envs` |
| Integrations | **None.** No Supabase or other marketplace integration is linked to the project | Vercel connector `list_project_connector_connections` |
| Live readiness | `HTTP 503` — `storage:"missing"`, `authentication:"unavailable"`, `fileStorage:"unavailable"`, `missing:["DATABASE_URL","ADMIN_EMAIL","AI4BD_SITE_URL","CRON_SECRET"]` | `GET https://ai4bd-gamma.vercel.app/health/ready` |
| Supabase project | **Could not be verified.** No Supabase project reference, URL, anon key, service-role key or Postgres connection string exists in the Vercel project, in the repository, in the build environment, or in a connected account | Repository search, Vercel project read; no Supabase connector is available in this session |
| Previous audit finding | **Not resolved.** The code that reports the problem is deployed; the database and authentication configuration it reports as missing is still absent | Readiness response above |

## Application architecture as found

- Node.js 24 server-rendered application (version 3.0.0), one runtime dependency (`postgres@3.4.7`), deployed as a single Vercel function (`api/site.js`) with a daily cron.
- All persistent state lives in one PostgreSQL table, `ai4bd_records(kind, id, owner, body, changed)`, with a primary key on `(kind, id)` and two indexes. Schema version 1 is applied by idempotent migrations at start (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`). There was no unfinished migration.
- Identity: scrypt credentials, hashed session tokens (7 days), one-time codes for recovery, roles decided on the server. No external authentication provider is used, so no conflicting authentication system exists.
- PostgreSQL connections use the Supabase-compatible pooler settings (`prepare:false`, pool of 3, verified TLS).

## Consequences for this release

1. **No staging environment exists.** The Hobby plan has a single production environment; preview deployments share it. A separate staging database therefore needs a second (free) Supabase project chosen by the owner. This is recorded as a blocker in `RELEASE.md`; nothing was deployed to production.
2. **Supabase Storage is not configured.** The platform is implemented against Supabase Storage through an adapter that was tested against a fake service and refuses uploads with an explicit error when the service is not configured — it never falls back to the function's temporary filesystem.
3. **Everything that does not need the owner's credentials** was implemented and verified against isolated SQLite and PostgreSQL databases through the same code path that production uses. The owner's remaining steps are listed in `CONFIGURATION.md`.
