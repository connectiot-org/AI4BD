# Deployment and integration handbook

This document describes the current application (version 3.0.0). The production status, blockers and release decision live in [production/RELEASE_REPORT.md](production/RELEASE_REPORT.md); operating procedures live in [production/RUNBOOK.md](production/RUNBOOK.md).

## Configuration contract

Server-side settings are read from the environment at runtime (Vercel project environment variables, or `.env.local` for local work). Nothing below is public build-time configuration: the browser never receives these values, and the public readiness endpoint reports only variable *names* that are missing, never values.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Production and preview | PostgreSQL connection string (Neon). Vercel aliases `POSTGRES_URL`, `DATABASE_URL_UNPOULED` and `POSTGRES_URL_NON_POOLING` are accepted. An empty or missing value disables storage; a hosted site then renders static content with a notice instead of empty lists. |
| `ADMIN_EMAIL` | Production | The account that may grant roles and open intakes. Bootstrap only an address you control. |
| `AI4BD_SITE_URL` | Production and preview | Public HTTPS origin of the deployment, used for same-origin checks, canonical links and the deployment identity check. |
| `CRON_SECRET` | Production | Bearer secret for `GET /api/cron` (daily reminders and cleanup), compared in constant time. |
| `RESEND_API_KEY` + `MAIL_FROM` | One email route | Resend delivery for sign-in, recovery and verification codes. Both must be set together. |
| `NEON_AUTH_BASE_URL` | Alternative email route | Neon Auth OTP delivery instead of Resend. |
| `AI4BD_CONTACT_EMAIL` | Optional | Published contact address (default `info@ai4bd.org`). |
| `AI4BD_ENABLE_INDEXING` | Optional | `true` only on the approved production environment after explicit approval. Preview deployments stay `noindex`. |
| `AI4BD_AI_ENDPOINT` / `AI4BD_AI_MODEL` / `AI4BD_AI_KEY` | Optional | Server-side lesson assistant; all three or none. A partial configuration is reported as `misconfigured` by readiness. |
| `AI4BD_AI_DAILY_LIMIT` | Optional | Site-wide assistant requests per day (default 300). |
| `AI4BD_DONATION_URL` | Optional | HTTPS donation link. |
| `DEMO_DATA`, `DB_FILE`, `PORT` | Local only | Local practice mode with SQLite. Never set on Vercel. |

Copy `.env.example` for the full list. `.env.local` is ignored by Git and must never be committed; `npm run scan:secrets` checks tracked files before every release.

## Readiness and identity

- `GET /health/live` — liveness. Returns `{"ok":true,"release":"<7-character commit or null>"}` and no configuration. Needs no database.
- `GET /health/ready` — readiness. `200` only when storage is connected, the schema is current, sign-in is possible, the site is not in local practice mode and every required setting is present. Otherwise `503` with the names of the missing settings (`missing`), the schema state (`schema`, `schemaVersion`) and the release (`release`, `version`).
- `npm run check:live -- --url https://<deployment> --sha <commit>` compares the deployment's release with the expected commit, probes both endpoints and exits non-zero when the site is not ready, is the wrong deployment or is unreachable.

## Vercel settings

| Setting | Value |
| --- | --- |
| Git repository | `connectiot-org/AI4BD` |
| Production branch | `main` (changes are merged from `release/production-hardening` after review) |
| Root directory | `./` |
| Framework preset | Other |
| Node.js | 24.x (declared in `engines`; the project setting should match) |
| Install command | `npm ci --no-audit --no-fund` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Function region | `lhr1` — choose the database region to match (see RUNBOOK) |
| Cron | `0 3 * * *` → `/api/cron`, defined in `vercel.json` |

## Environments

- **Production**: all required variables set; indexing only after approval.
- **Preview**: `DATABASE_URL`, `AI4BD_SITE_URL` (the preview URL or the production origin) and an email route; `AI4BD_ENABLE_INDEXING` is ignored (always `noindex`).
- **Local**: `npm run dev` or `npm run preview` starts the site with SQLite in `.data/` and practice accounts. Practice mode shows local verification codes instead of sending email. It is never used on Vercel.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: `npm ci`, `npm run build`, `npm test` (SQLite), `npm run test:pg` (PostgreSQL 17 service), `npm run scan:secrets` and `npm audit --audit-level=high`. On pushes to `main`, with `vars.AI4BD_SITE_URL` configured, it also runs `check:live` against the production deployment.
