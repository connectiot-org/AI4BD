# Release Report — AI4BD production hardening

| | |
| --- | --- |
| Branch | `release/production-hardening` (7 commits after `c11d9c7`) |
| Head commit | `67f7d6f` (plus this documentation commit) |
| Application version | 3.0.0 · Node.js 24.x |
| Report date | 31 December 2026 |
| Decision | **BLOCKED** |

## Decision

**BLOCKED** — the engineering work on the branch is complete and verified locally, but the release cannot be declared GO because the live deployment still has no database, administrator, cron secret or email route, and the branch has not been pushed or run through CI. Every blocker below is an owner action; none requires further code changes in this branch.

### Blockers

| # | Blocker | Owner action | Reference |
| --- | --- | --- | --- |
| 1 | No `DATABASE_URL`, `ADMIN_EMAIL`, `CRON_SECRET`, email route on the Vercel project | provision Neon, set the variables (Production and Preview) | RUNBOOK § Owner setup 1–3 · ISSUES INF-01, REL-04 |
| 2 | Branch not pushed, no pull request, CI never ran | push the branch from the delivered bundle, open the PR, confirm the three checks pass | RUNBOOK § Owner setup 6 · ISSUES REL-01, REL-02 |
| 3 | Vercel project Node setting (26.x) and `AI4BD_SITE_URL` not applied | set in the Vercel dashboard | ISSUES REL-03, REL-05 |
| 4 | No backup or restore drill for the team project | run the first drill after the database exists | ISSUES INF-08 · RUNBOOK § Backup and restore |
| 5 | Production load test and field Web Vitals not measured | run the 10k / 100 concurrent / 30 min test and collect RUM after the preview deployment | ISSUES SEC-07, UI-03 · PERFORMANCE_REPORT |

### Why not NO-GO

Nothing found blocks the design: authorisation is enforced on the server and covered by negative tests; the identity gap (unverified email) is closed; the database changes are additive; dependency and secret scans are clean; 69 tests pass on SQLite and PostgreSQL.

## What was delivered

### Phase 1 — Infrastructure (P0)
Readiness names missing settings, reports schema version and release; liveness endpoint; release identity baked at build; deployment checker rewritten (`check:live`, `connect-neon`); versioned migrations with shape validation; mail failures logged and surfaced; constant-time cron secret with a daily schedule; structured request logs with request ids; honest storage notice on public pages. Blockers 1 and 4 remain owner actions.

### Phase 2 — Product / LMS
Verified-email gate for applications, enrolment and invitation acceptance (hosted); learning, admissions and portal suites run on PostgreSQL for the first time — all passing.

### Phase 3 — Security, privacy, reliability
Negative authorisation suite (cross-account, cross-organisation, role boundaries, request validation, redirect targets, escaping); render-time URL backstop; framing and cross-origin headers; error pages without canonical tags; secret scanning and dependency audit in CI; stale deployment documentation corrected.

### Phase 4 — Database engineering
Atomic counters outside the global lock; catalogue loaded only by the actions that need it; scoped booking reads with the capacity check across all attendees. Local evidence: mixed load +28–40 % throughput, page-view p95 −21–28 %, simple writes +45 %. Load test at production scale not run (blocker 5).

### Phase 5 — Assistant
Site-wide daily budget, honest failure reporting (`502`/`503`, never fabricated output), structured usage logs without prompt text, `misconfigured` state for partial configuration.

### Phase 6 — UI / UX
Headless browser sweep over 15 pages at 360/390/768/1024/1440: no overflow, no console errors, one `h1`, `lang` set, labelled inputs, no target under 24 px, no text under 12 px, CLS 0; sign-in and recovery flows exercised through real JavaScript. INP and production LCP not measured (blocker 5).

### Phase 7 — Testing, deployment, release
CI workflow (build, SQLite tests, PostgreSQL integration, secret scan, audit, readiness on `main`); release identity verified by `check:live`; this report. First CI run pending the push (blocker 2).

## Verification summary

| Check | Result |
| --- | --- |
| `npm run build` | 46 prerendered routes, release identity written |
| `npm test` (SQLite) | 69 / 69 pass |
| `npm run test:pg` (PostgreSQL 19 local; 17 in CI) | 69 / 69 pass |
| `npm run scan:secrets` | no secrets detected |
| `npm audit --audit-level=high` | 0 vulnerabilities |
| Browser sweep | 75 / 75 loads without overflow, console errors, small targets or text under 12 px |
| Live deployment (`ai4bd-gamma.vercel.app`, baseline code) | readiness `503`, liveness `404` — unchanged until this branch is deployed |

## How to proceed

1. Complete RUNBOOK § Owner setup steps 1–3 (database and variables).
2. Push the branch from `ai4bd-release.bundle` and open the pull request (step 6).
3. Confirm CI green; verify the preview with `check:live` (step 7).
4. Run the load test and record Web Vitals on the preview.
5. Merge, verify production (step 8), run the restore drill, then re-issue this report as **GO**.

## Remaining risks after the blockers are cleared

- Registration signs in before verification; only submissions are gated.
- One global write lock (≈ 19 writes/s at 5 ms added latency) bounds scale; defer to DB-05.
- Retired deployment `ai4bd.vercel.app` remains public until retired (REL-06).
- Indexing stays off until approved (REL-07).
