# AI4BD Research Lab — task record

Branch `feature/private-research-portal`, based on `main` at `966cb47` (merge of PR #1). Record updated 2027-01-01 at the end of the implementation pass.

Status values: **Done** — implemented and verified by an executed test or an executed check (the evidence column names it). **Blocked** — cannot be completed by the engineering side; the exact blocker is given. Nothing in this record is marked Done on the basis of code reading alone.

## Phase 1 — Inspect infrastructure

| Check | Status | Evidence |
| --- | --- | --- |
| Repository, Vercel project, deployments, environment variables, integrations, live readiness inspected | Done | `INFRASTRUCTURE.md` (Vercel project read, `GET /health/ready` on the live site) |
| Previous audit finding (missing database and authentication configuration) rechecked | Done — **still not resolved** | Live readiness still `503` with `storage:"missing"`, `authentication:"unavailable"` |
| Existing schema and migrations inspected | Done | `MIGRATIONS.md` (one record table, schema version 1, no unfinished migration) |
| Supabase project configuration | **Blocked** | No Supabase project reference, URL, key or connection string exists in the Vercel project, the repository or this session; there is no Supabase connector. The project cannot be inspected or used until the owner provides it |

## Phase 2 — Invitation-only authentication

| Task | Status | Evidence |
| --- | --- | --- |
| Public registration refused on the server (`register` action) on every hosted deployment | Done | `tests/lab-hosted.test.mjs`, `tests/workspaces.test.mjs`, `tests/tour.test.mjs`, `tests/hosted.test.mjs` (PostgreSQL) |
| Legacy registration pages (`/signup`, `/portals`, Bengali variants) redirect to `/login` | Done | `tests/site.test.mjs`, `tests/workspaces.test.mjs`, `tests/lab-hosted.test.mjs` |
| Single sign-in page: email, password, show/hide password, sign in, recovery or administrator support; no signup, social sign-in or workspace choice | Done | `tests/lab-hosted.test.mjs`, `tests/site.test.mjs`; browser check at 390 px |
| Roles Administrator and Student Research Intern decided on the server; redirects `/admin` and `/dashboard` | Done | `tests/lab.test.mjs` |
| Students cannot grant themselves administrative access (role, status, student ID, MFA and reset actions refused) | Done | `tests/lab.test.mjs` |
| Administrator provisioning with a one-time password; nothing hard-coded; no reset during deployment | Done | `scripts/provision-admin.mjs`, executed by `tests/lab.test.mjs` |
| Mandatory initial password change with a restricted session | Done | `tests/lab.test.mjs`; browser check |
| Administrator second factor (TOTP with replay protection and recovery codes) | Done | `tests/totp.test.mjs` (RFC 6238 test vectors), `tests/lab.test.mjs`; browser check |
| Password recovery, administrator recovery scripts, session expiration and revocation | Done | `tests/authorization.test.mjs`, `tests/lab.test.mjs`, `scripts/admin-recover.mjs` (executed in `tests/lab.test.mjs`) |
| Administrative audit records | Done | `tests/lab.test.mjs` |

## Phase 3 — Student dashboard

| Task | Status | Evidence |
| --- | --- | --- |
| Sidebar (Workspace, Research, Lab, Personal), top bar, greeting, data-driven cards and tables, empty states | Done | `tests/lab.test.mjs` (empty and populated states), `tests/lab-hosted.test.mjs`; browser check of all student pages at 390 px (no horizontal overflow, no script errors) |
| Every navigation item leads to a working feature | Done | Each route is exercised by `tests/lab.test.mjs`; the navigation contains no other links |

## Phase 4 — Profile

| Task | Status | Evidence |
| --- | --- | --- |
| Student-editable and administrator-controlled fields separated and enforced on the server | Done | `tests/lab.test.mjs` (student attempts on controlled fields are refused) |
| Profile photo, internship documents and research evidence in private storage with validation, ownership checks and signed URLs | Done locally | `tests/storage.test.mjs` (adapter against a fake Storage service), `tests/lab.test.mjs` (ownership, isolation, refusal without storage) |
| Supabase Storage against the real service | **Blocked** | No Supabase credentials; the adapter has not been run against a real bucket |

## Phase 5 — Research management

| Task | Status | Evidence |
| --- | --- | --- |
| Projects with the ten-step research-to-product workflow and milestones | Done | `tests/lab.test.mjs` |
| Tasks: To Do → In Progress → Submitted → Under Review → Completed, revision requests, history | Done | `tests/lab.test.mjs` |
| Weekly reports: draft, submit, review, approve, revisions, history; due Sunday 23:59 Asia/Dhaka by default, configurable; overdue reminder once per report | Done | `tests/lab.test.mjs` (including the Monday → coming Sunday deadline) |
| Experiments with negative and inconclusive outcomes, limitations; research ideas | Done | `tests/lab.test.mjs` |
| GitHub-link submissions with versions and review history; official approval only by the administrator | Done | `tests/lab.test.mjs` |

## Phase 6 — Administrator dashboard

| Task | Status | Evidence |
| --- | --- | --- |
| Overview counters computed from stored records | Done | `tests/lab.test.mjs`; browser check |
| Students: create with a unique temporary password shown once, reset, activate, suspend, archive, search, CSV import | Done | `tests/lab.test.mjs` (including CSV line errors, pagination at 25 rows, suspension ending sessions) |
| Research administration: projects, teams, tasks, reports, submissions, publications, resources, announcements, meetings, documents, audit history, settings | Done | `tests/lab.test.mjs` |
| Every administrative operation authorised on the server | Done | `tests/lab.test.mjs` (anonymous and student requests refused for every administrative action) |

## Phase 7 — Database

| Task | Status | Evidence |
| --- | --- | --- |
| Existing structures inspected and reused; new record kinds documented; existing data untouched | Done | `MIGRATIONS.md`; `tests/lab.test.mjs` run on PostgreSQL |
| Server-side authorisation and ownership checks in the writing transaction (RLS not applicable to a direct PostgreSQL role — explained) | Done | `MIGRATIONS.md`; cross-student isolation tests |
| Least-privilege database role on the real project | **Blocked** | Requires Supabase access; the SQL is provided in `MIGRATIONS.md` for the owner |

## Phase 8 — Announcements, skills, learning

| Task | Status | Evidence |
| --- | --- | --- |
| Announcements; timestamps stored in UTC and displayed in Asia/Dhaka time | Done | `tests/lab.test.mjs` ("8 Jan 2027, 22:00 Dhaka") |
| Skills list distinguishing self-reported from administrator-verified skills | Done | `tests/lab.test.mjs` |
| Existing learning platform linked, not rebuilt; no new certificates issued by the lab | Done | `tests/learning.test.mjs` (existing suite unchanged in behaviour) |

## Phase 9 — Security and performance

| Task | Status | Evidence |
| --- | --- | --- |
| Unauthorised requests tested directly against protected routes and server actions | Done | `tests/lab.test.mjs`, `tests/lab-hosted.test.mjs`, `tests/authorization.test.mjs` |
| Suspended student loses access at once, including live sessions | Done | `tests/lab.test.mjs` |
| No private key or service-role key reaches the browser; readiness exposes no values | Done | `tests/storage.test.mjs`, `tests/lab-hosted.test.mjs`, `tests/hosted.test.mjs` |
| Pilot scalability measured with synthetic accounts in an isolated environment | Done locally | `scripts/lab-scale.mjs` on an isolated local PostgreSQL; numbers in `SECURITY_AND_PERFORMANCE.md` |
| Load test on staging infrastructure | **Blocked** | No staging database exists (see Phase 10) |

## Phase 10 — Testing

| Task | Status | Evidence |
| --- | --- | --- |
| Automated suites executed (SQLite and PostgreSQL) | Done | `RELEASE.md` lists every file and its result |
| Browser-based integration test | Done locally | Headless Chromium against the local practice server: sign-in, forced password change, second-factor enrolment, student provisioning, student sign-in, every lab page at 390 px |
| Browser-based integration test against staging Supabase infrastructure | **Blocked** | No Supabase credentials and no staging environment: the Vercel project is on the Hobby plan (one production environment, no environment variables configured) |
| Deploy to staging first | **Blocked** | Same blocker; nothing was deployed |
| Promote to production | **Blocked — by design** | Requires the owner's approval; not requested, not performed |

## Phase 11 — Release

See `RELEASE.md` for the release record, the list of mandatory requirements with their status, and the exact owner actions that remain.

## Known limitations

- The lab interface is available in English only; the public site and the sign-in page remain bilingual (English and Bengali).
- The previous admissions page (`/apply`) still exists at its address; its navigation link was removed with the other registration links, and submitting it requires an account, which can no longer be created publicly.
- The earlier member areas (`/student`, `/workspace/*`, `/teaching`, `/business`) remain in the code base for accounts created before this release and are reachable only after signing in.
- The administrator can still open the earlier staff tabs of the administration area (reviews, intakes, programmes, content, inbox, events, reports, workspaces, access); they are not part of the lab navigation.
- The scale figures were measured on the development sandbox with an embedded PostgreSQL, not on Vercel or Supabase.
