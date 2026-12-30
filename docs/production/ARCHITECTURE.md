# Architecture

## Shape

```
Browser ──HTTPS──► Vercel edge ──► Fluid function api/site.js (Node 24, region lhr1)
                                        │  rewrites: /<route> → /api/site?__route=<route>
                                        │  static assets and prerendered pages from dist/
                                        ▼
                                   src/server.mjs  (routing, headers, request id, logs)
                                        │
                   ┌────────────────────┼──────────────────────┐
                   ▼                    ▼                      ▼
             src/portal.mjs       src/actions.mjs        src/staff.mjs
             member pages          POST /actions          staff pages
                   │                    │                      │
                   └────────────────────┴──────────────────────┘
                                        │  src/db.mjs: repository over ai4bd_records
                                        ▼
                               PostgreSQL (Neon)  ── one global advisory lock per write transaction
                                        │
                   ┌────────────────────┼───────────────────────┐
                   ▼                    ▼                       ▼
             Resend / Neon Auth    AI provider (optional)   cron GET /api/cron (CRON_SECRET)
```

## Modules

| Module | Responsibility |
| --- | --- |
| `src/server.mjs` | security headers, request id, route table, body limits and origin checks, readiness/liveness, cron, error handling, structured request logs |
| `src/db.mjs` | configuration (`cfg`, `live`, `practice`), `configurationProblems()`, `log()`, PostgreSQL or SQLite connection, `repository()` (`get`, `list`, `listBy`, `set`, `del`, `count`, `seatsUsed`, `assignedAddress`, `hasMemberHistory`, `unreadCount`, `cleanup`), `write()` with the global lock, `migrate()` |
| `src/identity.mjs` | registration, sign-in, recovery, verification, password change, session rotation, `requireVerified` |
| `src/actions.mjs` | `perform()`: validation helpers (`val`, `opt`, `choice`, `url`), role resolution and checks, application, booking, enquiry, content, intake, role and mail actions, dispatch to learning and assistant actions |
| `src/learning-actions.mjs`, `src/learning.mjs`, `src/learning-ui.mjs` | courses, releases, enrolment, lessons, quizzes, marking, certificates, teams and seats |
| `src/assistant.mjs` | optional AI drafting with per-member and site-wide budgets |
| `src/reminders.mjs` | daily reminder and cleanup work run by cron |
| `src/catalog.mjs` | catalogue of content, tracks, intakes, settings and questions; `roleFor` |
| `src/ui.mjs`, `src/public.mjs`, `src/portal.mjs`, `src/staff.mjs`, `src/account-ui.mjs`, `src/member-shell.mjs` | server-rendered HTML (English and Bengali) |
| `public/assets/*.js` | progressive enhancement: forms post JSON to `/actions` and follow the returned path |
| `api/site.js`, `vercel.json` | Vercel function entry, rewrites, cron schedule |
| `scripts/` | `build.mjs` (prerender + release identity), `live-check.mjs`, `connect-neon.mjs`, `secret-scan.mjs`, `ui-check.sh`, `serve.mjs` |
| `tests/` | `node --test` suites; `helpers/database.mjs` isolates PostgreSQL runs |

## Principles kept in this branch

- **Server-side authority.** Every decision about identity, role, ownership and capacity is made in `perform()` or below, under the write lock when it matters.
- **One source of truth for readiness.** `configurationProblems()` names what is missing; the readiness endpoint, logs and the deployment checker all read it.
- **No silent failure.** Mail, counters and the assistant log structured events on failure; the assistant never returns fabricated output; a hosted site without storage says so on the page.
- **Idempotent, versioned start-up.** The database is migrated and validated inside the first locked transaction; readiness refuses an outdated schema.
- **Minimal moving parts.** One dependency, one table, one function. The Phase 4 work reduced per-request work (atomic counters, lazy catalogue, scoped reads) rather than adding infrastructure.

## Environments

- **Local practice**: `npm run dev` — SQLite in `.data/`, practice accounts, local verification codes shown in the page.
- **Preview on Vercel**: real database and email route, `noindex`, `AI4BD_SITE_URL` set to the preview or production origin.
- **Production**: all required settings, indexing only after approval.

## Operational contract

See [RUNBOOK.md](RUNBOOK.md). The release decision and blockers are in [RELEASE_REPORT.md](RELEASE_REPORT.md).
