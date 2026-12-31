# Issue Register

Every item has an identifier, a severity, the observed and expected behaviour, how to reproduce it, the root cause, what was done, how it is regression-tested and the evidence. Evidence marked *local* was produced in this workspace (SQLite, embedded PostgreSQL 19.0 and a headless Chromium) — none of it is a measurement of the public site.

Severity: **P0** blocks release · **P1** fix before release · **P2** fix in this release if possible · **P3** improvement.

Status: **Fixed** (implemented and tested) · **Blocked** (needs an owner decision, credential or connector confirmation) · **Deferred** (documented, not in this release).

## Summary

| Severity | Fixed | Blocked | Deferred |
| --- | --- | --- | --- |
| P0 | 7 | 3 | 0 |
| P1 | 12 | 1 | 1 |
| P2 | 5 | 0 | 5 |
| P3 | 2 | 0 | 0 |

PRD-02 records the scope of the product review and is not counted.

---

## Infrastructure

### INF-01 · P0 · Deployment runs without database, administrator or email configuration
- **Current**: `GET https://ai4bd-gamma.vercel.app/health/ready` → `503 {"ok":false,"storage":"missing","authentication":"unavailable",...}`; the Vercel project has no environment variables and no Neon integration. **Expected**: readiness names what is missing; the site never presents empty lists as current data.
- **Reproduce**: open the readiness endpoint of the Gamma deployment.
- **Files**: `src/db.mjs` (`configurationProblems`), `src/server.mjs` (readiness), `src/ui.mjs` (storage notice), `.env.example`, `docs/DEPLOYMENT.md`.
- **Root cause**: the previous deployment's configuration (other Vercel account) was never migrated to the team project; readiness could not say which settings were absent.
- **Solution**: readiness now returns `missing` (variable names only), `schema`, `schemaVersion`, `release` and `assistant`; pages rendered without storage show a notice in English and Bengali; the configuration contract is documented.
- **Status**: Fixed in code. **Blocked** for the live site: the owner must provide `DATABASE_URL` (Neon), `ADMIN_EMAIL`, `CRON_SECRET` and an email route in the Vercel project (Production and Preview).
- **Regression test**: `tests/hosted.test.mjs` — health probe fields, `missing` equals `['DATABASE_URL']` without storage, notice rendered in EN/BN.
- **Evidence**: local run with no database → `503`, `missing:["DATABASE_URL","ADMIN_EMAIL","AI4BD_SITE_URL","CRON_SECRET"]` when those are also absent; no secret values in the response (asserted).

### INF-02 · P0 · No liveness endpoint
- **Current**: `/health/live` → `404`. **Expected**: a cheap endpoint that needs no storage.
- **Solution**: `GET /health/live` → `200 {"ok":true,"release":"<sha7|null>"}`, `Cache-Control: private, no-store`.
- **Status**: Fixed. **Test**: `hosted.test.mjs` "Liveness answers without storage and carries no configuration".

### INF-03 · P1 · Deployments carry no release identity
- **Solution**: `scripts/build.mjs` writes `src/release.generated.js` (ignored by Git) with version, commit and build time; readiness and liveness expose the 7-character commit; `npm run check:live --sha` verifies the running deployment is the expected commit.
- **Status**: Fixed. **Test**: `tests/connection.test.mjs` (wrong-deployment verdict), `tests/build.test.mjs`.

### INF-04 · P0 · Deployment check targeted a retired deployment and had no identity check
- **Current**: `scripts/live-check.mjs` and `scripts/connect-neon.mjs` assumed `https://ai4bd.vercel.app`. **Expected**: any deployment URL, identity compared with a supplied commit, non-zero exit on failure.
- **Solution**: both scripts rewritten; retired origin reported explicitly; project and organisation identifiers read from `.vercel/project.json` or environment (no hard-coded IDs). A deployment that answers with Vercel Authentication's login redirect is reported as such instead of a generic network error (tested in `connection.test.mjs`).
- **Status**: Fixed. **Test**: `connection.test.mjs` (ready, not-ready, wrong-deployment, retired, unrelated, unreachable, argument validation).

### INF-05 · P0 · Schema changes were not versioned and readiness could not detect drift
- **Solution**: `migrate()` applies versioned, idempotent steps and records the applied versions in a `schema/version` record; readiness reports `schema: current|outdated|missing` and `schemaVersion`. The table shape is validated before use.
- **Status**: Fixed. **Test**: `hosted.test.mjs` (`schema`, `schemaVersion: 1`). See [DATABASE_MIGRATION.md](DATABASE_MIGRATION.md).

### INF-06 · P1 · Sender misconfiguration silently disabled account recovery
- **Current**: setting only one of `RESEND_API_KEY` / `MAIL_FROM` produced no signal. **Expected**: the pairing is checked and reported.
- **Solution**: `configurationProblems()` reports `RESEND_API_KEY+MAIL_FROM`; readiness reports `passwordRecovery`; mail delivery logs `mail_provider_rejected` / `mail_provider_unreachable` without mailbox addresses and fails with `503` instead of pretending success.
- **Status**: Fixed. **Test**: `hosted.test.mjs` "Missing sender configuration only disables recovery".

### INF-07 · P1 · Cron endpoint compared its secret with a plain equality and ran without one
- **Solution**: `CRON_SECRET` is required on hosted deployments; the presented bearer is compared with SHA-256 digests and `timingSafeEqual`; `403` otherwise. Daily schedule added to `vercel.json`.
- **Status**: Fixed. **Test**: `hosted.test.mjs` "The cron worker refuses requests without the configured secret".

### INF-08 · P0 · No database backup or restore procedure for the team project
- **Current**: no Neon project is attached to the team's Vercel project; no backup schedule or restore drill is recorded.
- **Solution**: the procedure (Neon branch protection, daily logical dumps, quarterly restore drill into a scratch branch, verification query) is written in [RUNBOOK.md](RUNBOOK.md#backup-and-restore).
- **Status**: **Blocked** — requires the owner to provision the Neon project (paid plan decision) and to perform the first drill. Nothing destructive was attempted.

### INF-09 · P1 · Logs were unstructured and could not be correlated
- **Solution**: JSON logs (`level`, `event`, `time`, `requestId`, `route`, `status`, `ms`); every response carries `X-Request-Id`; routes are labelled with identifiers redacted; `request_failed`, `access_denied`, `readiness_failed`, `counter_failed`, `mail_provider_*` and `assistant_request` events; passwords, cookies, mailbox addresses and keys are never logged.
- **Status**: Fixed. **Test**: `hosted.test.mjs` "Request logs are structured, correlated and free of credentials".

### INF-10 · P2 · Public pages rendered an empty catalogue as if it were current
- **Solution**: when a hosted site has no storage, pages show "Some live information, including intakes, courses and applications, is temporarily unavailable…" (EN/BN) with the contact address.
- **Status**: Fixed. **Test**: `hosted.test.mjs` "A hosted site without storage says so instead of presenting empty lists as current".

## Identity and product

### PRD-01 · P0 · Applications and enrolment accepted unverified email addresses
- **Current**: any registered address could submit an application or enrol; nothing confirmed the mailbox existed. **Expected**: hosted deployments require a verified address for applications, enrolment and invitation acceptance.
- **Solution**: `intent:'verification'` on the existing single-use `code`/`verify` actions (hashed, 5 attempts, 10 minutes, per-IP and per-address quotas); `requireVerified` gate in `apply` (submit), `lms.join` and `lms.accept`; banner in the member shell; verification panel on Account → Security. Local practice mode is exempt.
- **Files**: `src/identity.mjs`, `src/actions.mjs`, `src/learning-actions.mjs`, `src/member-shell.mjs`, `src/account-ui.mjs`, `public/assets/client.js`.
- **Status**: Fixed. **Test**: `hosted.test.mjs` "Hosted accounts must verify their email with a single-use code before applying" (PostgreSQL).
- **Remaining risk**: registration still signs the member in immediately (existing behaviour); the gate protects submissions, not the session.

### PRD-02 · P1 · Product review scope
- The learning, workspace, admissions and portal suites were run against real PostgreSQL for the first time in this branch (they previously ran only on SQLite). All 69 tests pass on both databases. No additional P0 product defect was found in this review; it was a code review plus automated tests, not a manual exploratory test of every screen.

## Security

### SEC-01 · P1 · No negative authorisation tests
- **Solution**: `tests/authorization.test.mjs` — cross-account (another member cannot read or mutate an enrolment), cross-organisation (a manager cannot touch another organisation's seats), role boundaries (instructor, editor, director, reviewer, mentor, partner, applicant), request validation (401/403/405/413/415, same-origin, marker header, body size), off-site redirect refusal, session revocation on password change, escaping of untrusted text and inert rendering of unsafe URLs.
- **Status**: Fixed. **Evidence**: 5/5 tests pass on SQLite and PostgreSQL.

### SEC-02 · P2 · Stored URLs had no render-time backstop
- **Solution**: `safeUrl()` in `src/ui.mjs`; `button()` and `link()` render an inert `<span>` for anything that is not HTTPS, site-relative, a fragment or `mailto:`, and for values containing whitespace or quotes.
- **Status**: Fixed. **Test**: `authorization.test.mjs` (javascript:, data:, protocol-relative and quote-injected values).

### SEC-03 · P3 · Error pages emitted canonical, hreflang and Open Graph tags
- **Solution**: suppressed when `p.status` is set. **Status**: Fixed.

### SEC-04 · P2 · Missing `X-Frame-Options`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`
- **Solution**: `DENY` / `same-origin` / `same-origin` on every response. **Status**: Fixed.

### SEC-05 · P1 · No secret scanning or dependency review in the release path
- **Solution**: `scripts/secret-scan.mjs` (private keys, database passwords, Resend/GitHub/AWS/Google/Slack keys, assigned settings) runs in CI and in `npm run scan:secrets`; `npm audit --audit-level=high` in CI. Scanner verified with planted secrets before use.
- **Status**: Fixed. The scanner now also works outside a git checkout (it walks the working tree instead of crashing) and is covered by `tests/secret-scan.test.mjs` (every rule, placeholders, fallback, clean scan of this repository).
- **Evidence**: `No secrets detected in tracked or new files.`; `npm audit` → 0 vulnerabilities.

### SEC-06 · P1 · Documentation pointed at the retired deployment
- **Solution**: `docs/DEPLOYMENT.md` rewritten for the current contract; links in `docs/WORKSPACES.md`, `docs/COURSES_BN.md` and `NEON_BN.md` made site-relative. **Status**: Fixed.

### SEC-07 · P1 · Load test at production scale — **Deferred**
- The required 10,000 accounts / 100 concurrent users / 30 minutes test was **not executed**: it needs a production-like database (Neon) and must not run against the public site. The local mixed-load benchmark below is the only measurement. See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Database

### DB-01 · P1 · Page views took the global write lock
- **Root cause**: `count()` was read-modify-write inside `write()`, so every programme, comparison or project page view competed with applications and enrolments for `pg_advisory_xact_lock`.
- **Solution**: `count(event)` is one atomic `INSERT … ON CONFLICT DO UPDATE` (`jsonb_set` on PostgreSQL, `json_set` on SQLite); page views call it on the read connection, outside the lock; failures are logged (`counter_failed`) and the page still renders.
- **Test**: `tests/scale.test.mjs` — 40 concurrent views counted exactly.
- **Evidence** (*local*, embedded PostgreSQL, 300 views + 60 writes fired together, 3 rounds): before 444–461 requests/s, view p95 648–679 ms; after 588–623 requests/s, view p95 492–519 ms.

### DB-02 · P1 · The full catalogue was loaded for every action
- **Root cause**: `perform()` called `catalog(db, true)` (≈ 2.9 MB with 2,000 content rows) before dispatching, including for `password`, `profile`, `logout`, `inquiry`.
- **Solution**: memoised lazy loader; only the actions that use the catalogue load it (admissions, content, intakes, team copy).
- **Evidence** (*local*, 200 concurrent profile saves): before 402 writes/s (0.50 s); after 584 writes/s (0.34 s).

### DB-03 · P1 · Full-table scans for bookings
- **Root cause**: the public event page, the `rsvp` action and the content editor called `db.list('booking')` and filtered in memory.
- **Solution**: `listBy(kind, field, value)` scoped read; the public event page reads only that event's bookings; `rsvp` checks the member's own bookings by owner and capacity by event. Caught during the change: an owner-scoped list would have broken capacity (it must count every attendee) — the suite's concurrent-booking test and the new cross-member capacity test guard this.
- **Test**: `tests/scale.test.mjs` (three members, two seats, simultaneous requests → exactly two places; cancellation frees one seat).

### DB-04 · P2 · Unbounded list reads, reminder N+1 and `/student` loading all organisations — **Deferred**
- `list()` defaults to `LIMIT 100000`; the reminder cron reads members one at a time; the learner portal loads every company and seat. None is a correctness problem at current data volume; each becomes one as records grow. Recommend scoped reads and pagination before the first intake with more than a few thousand records.

### DB-05 · P2 · Global advisory lock serialises all writes — **Deferred**
- Booking, enrolment and placement decisions rely on one lock to stay correct across serverless instances (measured ≈ 18.7 writes/s with 5 ms extra latency). Replacing it with row-level locks or per-aggregate locks is a design change that needs its own test campaign; this release instead removed the work that did not need the lock (DB-01, DB-02).

## Assistant

### AI-01 · P1 · No site-wide budget
- **Solution**: `AI4BD_AI_DAILY_LIMIT` (default 300) quota in addition to the per-member 12/hour quota; every request sent to the provider counts.
- **Test**: `tests/assistant-budget.test.mjs` (budget exhausted → `429` before any provider call).

### AI-02 · P1 · Provider failures were swallowed
- **Current**: `catch{}` produced a generic `502` with no record. **Expected**: failures are distinguishable, logged and never replaced with fabricated output.
- **Solution**: provider errors → `502`, network/timeout → `503`, empty content → `502`; `assistant_request` log events with outcome, status and duration (no prompt text, keys or addresses); staff Insights show replies and failures.
- **Test**: `assistant-budget.test.mjs`.

### AI-03 · P2 · Partial configuration silently disabled the assistant
- **Solution**: `assistantState()` → `enabled | misconfigured | disabled`, reported by readiness. **Test**: `assistant-budget.test.mjs` (five configurations).

## User interface

### UI-01 · P2 · Text links smaller than the WCAG 2.2 minimum target
- **Current**: arrow links, footer links and the "Show password" button were 20–22 px high (SC 2.5.8 requires 24 × 24 CSS px). **Solution**: minimum height 24 px. **Evidence**: headless sweep before/after — 23–32 small targets per page → 0 across all 75 loads (inputs inside their labels count as the label; `.tick` labels and the member header language link were raised to 24 px).

### UI-02 · P3 · Mobile labels below 12 px
- Kicker labels were 11 px and the hero caption 9 px on mobile, the hero caption 10.5 px on desktop, overview labels 11 px and sidebar group labels 11 px; all are 12 px now. Final sweep: no text below 12 px on any of the 75 loads.

### UI-03 · P1 · Performance targets measured locally only — field measurement pending
- **Evidence** (*local*, headless Chromium, 15 pages × 5 widths = 75 loads): no horizontal overflow, no console errors, exactly one `h1` and a `lang` per page, no unlabelled inputs, no target under 24 px, no text under 12 px, LCP median 72 ms / max 220 ms, CLS 0. INP was **not** measured (needs real interactions on the deployed site). Field measurement against the deployment is pending the release.

## Release

### REL-01 · P0 · No continuous integration
- **Solution**: `.github/workflows/ci.yml` — `node --version` via `.nvmrc` (24), `npm ci --no-audit --no-fund`, `npm run build`, `npm test`, PostgreSQL integration (`npm run test:pg`), `npm run scan:secrets`, `npm audit --audit-level=high`, and `check:live` on `main` when `vars.AI4BD_SITE_URL` is set.
- **Status**: Fixed. First run on GitHub for commit `b8a654c` passed: `Install, build, test (SQLite)` and `Integration tests (PostgreSQL 17)`; `Production readiness (read-only)` is skipped by design outside `main`.

### REL-02 · P0 · Branch push and pull request
- **Status**: Fixed — branch `release/production-hardening` pushed to `connectiot-org/AI4BD` and [pull request #1](https://github.com/connectiot-org/AI4BD/pull/1) opened against `main`, CI green. Merging is an owner decision after the environment blockers are cleared. Nothing was merged or deployed to production.

### REL-03 · P0 · Vercel project settings — **Blocked**
- `nodeVersion` 24.x and `AI4BD_SITE_URL` were requested through the connector and **not applied** (confirmation not received). Owner action in the Vercel dashboard.

### REL-04 · P0 · Production secrets and data — **Blocked**
- `DATABASE_URL`, `ADMIN_EMAIL`, `CRON_SECRET`, email route, database region: owner-provided. No secret was created, copied or guessed by this work.

### REL-05 · P2 · Vercel project Node setting differs from `engines` — **Deferred**
- The project setting says 26.x; `engines.node` (24.x) wins at build time. Align the project setting to 24.x when REL-03 is done.

### REL-06 · P2 · Retired deployment still public — **Deferred**
- `https://ai4bd.vercel.app/` (other account) still serves a site with a working database. The owner should retire it or redirect it to the production domain to avoid two sources of truth.

### REL-07 · P2 · Public indexing — **Deferred**
- Indexing stays disabled (`robots.txt: Disallow: /`) until production readiness is confirmed and the owner approves `AI4BD_ENABLE_INDEXING=true`.
