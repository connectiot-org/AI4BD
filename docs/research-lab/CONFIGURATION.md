# Research lab — configuration

Every setting is an environment variable. No credential is stored in the repository, in client-side code or in logs. `GET /health/ready` reports only the **names** of missing variables, never values.

## Required for a hosted deployment

| Variable | Purpose | Example shape (not a real value) |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for the application. Use the Supabase **session pooler** address (port `5432`) or the transaction pooler (port `6543`); the application connects with `prepare:false` and a pool of 3, which works with both. | `postgresql://<user>:<password>@db.<project-ref>.supabase.co:5432/postgres` |
| `ADMIN_EMAIL` | The single administrator account. The server grants the Administrator role **only** to a successful sign-in with this exact address. All other lab accounts are Student Research Interns. | `info@ai4bd.net` |
| `AI4BD_SITE_URL` | Canonical public address of the deployment, used for origin checks, canonical links and the password-recovery links. Must be `https://`, without credentials, query or fragment. | `https://ai4bd-gamma.vercel.app` |
| `CRON_SECRET` | Shared secret that authorises the daily cron invocation (`/api/cron`). Generate with `openssl rand -hex 32`. | 64 hex characters |

## Required for private file storage (profile photos, internship documents, research evidence)

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Project URL, `https://<project ref>.supabase.co`. Must match `^https://[a-z0-9-]+\.supabase\.co$`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key of the **same** project. Stays on the server only; it is never sent to the browser. Reads use signed URLs that expire after 30 seconds. |
| `SUPABASE_BUCKET` | Optional. Bucket name, default `ai4bd-private`. The bucket must exist and be **private** (no public access). |

Without these three, uploads answer `503` with a clear message and readiness reports `fileStorage:"unavailable"`. Files are never written to the function's temporary filesystem.

## Optional

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` and `MAIL_FROM` | Email delivery (password recovery codes, notifications). Both or neither. Without them, notifications are delivered in application and password recovery falls back to administrator support. |
| `AI4BD_ENABLE_INDEXING` | `true` allows search-engine indexing of public pages. Leave unset until production readiness is confirmed and indexing is explicitly approved. |
| `AI4BD_AI_ENDPOINT`, `AI4BD_AI_KEY`, `AI4BD_AI_MODEL`, `AI4BD_AI_DAILY_LIMIT` | Learning assistant. Without them the assistant is disabled; it is never replaced by simulated output. |
| `AI4BD_CONTACT_EMAIL`, `AI4BD_DONATION_URL` | Public contact address and donation link shown on public pages. |
| `NEON_AUTH_BASE_URL` | Legacy alternative recovery path. Not needed; leave unset. |

## Setting the variables in Vercel

The project currently has **no** environment variables (verified 2027-01-01). Add them under Project → Settings → Environment Variables for the **Production** environment (and Preview only once a separate staging database exists). Never paste a service-role key or database password into a commit, pull request, issue or chat message.

After adding the variables, redeploy and confirm:

```bash
curl -s https://ai4bd-gamma.vercel.app/health/ready
```

The expected result is `{"ok":true, …}` with `storage:"connected"`, `authentication:"configured"`, `passwordRecovery:"configured"` and `fileStorage:"supabase"`. If `ok` is `false`, the `missing` array names the variables still absent.

## Local development and tests

Local runs need no credentials: without `DATABASE_URL` the application uses an isolated SQLite file in practice mode. Tests ignore any `DATABASE_URL` present on the machine unless `AI4BD_TEST_PG=1` is set together with a **local** test database (`postgres://test@127.0.0.1:<port>/postgres`); any other address is refused.

```bash
npm ci
npm test                                                   # SQLite, isolated
npm ci --prefix tools/pg                                   # once: local PostgreSQL binaries
node tools/pg/start.mjs 5433                               # local PostgreSQL on port 5433
AI4BD_TEST_PG=1 DATABASE_URL='postgres://test@127.0.0.1:5433/postgres' npm test
```
