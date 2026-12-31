# QA Matrix

Test command: `npm test` (SQLite) and `npm run test:pg` (PostgreSQL; locally `AI4BD_TEST_PG=1 DATABASE_URL=postgres://test@127.0.0.1:5433/postgres npm test`). Both runs: **69 tests, 69 pass, 0 fail** on branch `release/production-hardening` (head at the time of the release report). Every test below was executed; nothing in this matrix is marked passed without a run.

| Area | What is verified | Automated tests (file) | Other evidence |
| --- | --- | --- | --- |
| Deployment and build | `dist/` assets served, pages rendered through the Vercel function, legacy routes, robots, HEAD, error pages | `build.test.mjs`, `site.test.mjs` "Legacy entries…" | `npm run build` → 46 prerendered routes |
| Readiness and liveness | fields, status codes, no secrets, missing-variable names | `hosted.test.mjs` (health, liveness) | local readiness JSON with and without storage |
| Configuration contract | sender pairing, Postgres aliases, invalid URL never enables local fallback | `hosted.test.mjs` | `.env.example`, `docs/DEPLOYMENT.md` |
| Deployment identity | release sha in health, checker verdicts | `connection.test.mjs` | `npm run check:live` against Gamma → not-ready (baseline code) |
| Cron | secret required, constant-time compare | `hosted.test.mjs` | — |
| Logging | structured, correlated, credential-free | `hosted.test.mjs` | log lines in local runs |
| Email verification | code request, single use, replay refused, gate lifted | `hosted.test.mjs` (PostgreSQL) | banner and panel markup asserted |
| Authentication | sign-in, one-use codes, origin checks, role checks, recovery replaces codes, sessions ended | `site.test.mjs`, `workspaces.test.mjs` (OTP retirement, reserved roles, challenge limits) | — |
| Registration and workspaces | student-only registration, no privileged grant, four choices, racing submissions, malformed input | `workspaces.test.mjs` | — |
| Authorisation (negative) | cross-account, cross-organisation, role boundaries, request validation, redirect targets, escaping | `authorization.test.mjs` | 5/5 |
| Learning / LMS | enrolment, immutable releases, seat concurrency, invitations, isolation, timed quizzes, marking, consent, certificates, PDF data, revocation, reminders, reconnection | `learning.test.mjs` | first PostgreSQL run in this branch |
| Admissions | review assignment, decisions, acceptance, mentor visibility, cohort creation, seat limits, withdrawal | `site.test.mjs` | — |
| Publishing | permissions, drafts, revisions, bilingual content, filters, announcements | `site.test.mjs` | — |
| Bookings | last seat under concurrency, cancellation, event edits, cross-member capacity | `site.test.mjs`, `scale.test.mjs` | — |
| Counters | exact counting under concurrency | `scale.test.mjs` | `evidence/bench-views.txt`, `evidence/bench-writes.txt` |
| Notifications | member reads only own in-app notifications | `site.test.mjs` | — |
| Assistant | consent, assignment, no quiz keys sent, budget, honest failures, logging, configuration states | `assistant.test.mjs`, `assistant-budget.test.mjs` | — |
| Return routes | `next` stays inside the site | `authorization.test.mjs` | — |
| Secrets and dependencies | no secrets in tracked files; every scanner rule; scanner works outside a git checkout; no known high/critical advisories | `secret-scan.test.mjs`, `scripts/secret-scan.mjs`, `npm audit` | both clean |
| Responsive layout | 15 pages × 360/390/768/1024/1440: no horizontal overflow, no console errors (75/75) | `scripts/ui-check.sh` (manual, headless Chromium) | `evidence/ui-check.json`, `evidence/home-360.png`, `evidence/home-1440.png` |
| Accessibility (automated subset) | one `h1`, `lang`, alt attributes, labelled inputs, named controls, no duplicate ids, 24 px targets, no text under 12 px (75/75) | `scripts/ui-check.sh` | same file |
| Performance (lab) | LCP, CLS on 75 local loads | `scripts/ui-check.sh` | median LCP 72 ms, max 220 ms, CLS 0 — local only |
| Browser interaction | recovery form, sign-in and member dashboard at 390 px through real JavaScript | manual, headless Chromium | `evidence/dashboard-390.png` |
| Production load test | 10,000 accounts, 100 concurrent, 30 minutes | — | **Not executed** (see PERFORMANCE_REPORT) |
| Production Web Vitals | LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms on the deployed site | — | **Not measured** (needs the deployment) |

## Not covered by automation

Manual exploratory testing of every screen, visual regression, screen-reader testing, and field performance. These remain release-gate items for the owner's QA pass after deployment to a preview environment with real data.
