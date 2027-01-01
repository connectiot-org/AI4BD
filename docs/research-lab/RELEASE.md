# AI4BD Research Lab — release record

| | |
| --- | --- |
| Branch | `feature/private-research-portal`, based on `main` at `966cb47` (merge of PR #1) |
| Application | AI4BD web application 3.0.0, Node.js 24, one runtime dependency (`postgres@3.4.7`) |
| Record date | 2027-01-01 |
| Production deployment | **Not changed.** Nothing from this branch was deployed or promoted |

## Decision

**BLOCKED — the platform is not declared production-ready.**

The research lab platform is implemented and verified locally against SQLite and PostgreSQL, and the approved public homepage is preserved. The brief allows production readiness to be declared only when every mandatory requirement has been verified. Four requirements need infrastructure that is not reachable from this session (the Supabase project and a staging environment) or the owner's decision, so they are unverified and the decision is BLOCKED rather than GO. The exact blockers and the owner actions that resolve them are listed below.

## What the release contains

| Area | Delivered |
| --- | --- |
| Authentication | Invitation-only: public registration refused on the server; legacy registration pages redirect to the single sign-in page; roles Administrator and Student Research Intern decided on the server; mandatory password change; second factor for the administrator (TOTP with recovery codes); session expiration and revocation; audit trail |
| Administrator provisioning | `npm run admin:provision` (one-time password, never resets), `npm run admin:recover` (owner-run password and second-factor recovery) |
| Student portal | Dashboard, tasks, projects, weekly reports, submissions, calendar, experiments, ideas, publications, dataset resources, announcements, team directory, research resources, learning platform link, profile, skills, reviews, certificates, internship documents, notifications, settings |
| Administrator dashboard | Overview counters; students (create, reset, activate, suspend, archive, CSV import); projects, teams, tasks, reports, submissions, lab content, announcements, meetings, documents, audit history, settings |
| Storage | Adapter for private Supabase Storage (validated uploads, ownership checks, signed URLs); explicit refusal when not configured |
| Public site | Navigation loses the registration and portal entry links; the account link leads to `/login`; homepage content, branding, typography and animations unchanged |
| Documentation | This record, `TASKS.md`, `INFRASTRUCTURE.md`, `CONFIGURATION.md`, `ADMIN_PROVISIONING.md`, `MIGRATIONS.md`, `BACKUP_ROLLBACK.md`, `SECURITY_AND_PERFORMANCE.md` |

## Verification performed

Every row was executed; nothing in this table is inferred from reading code. Detailed figures are in `SECURITY_AND_PERFORMANCE.md`.

| Check | Environment | Result |
| --- | --- | --- |
| Automated test suite — PostgreSQL mode (`AI4BD_TEST_PG=1`) | Isolated local PostgreSQL 19.0 | **17 files, 92 tests, 0 failures** (lab suite 16/16) |
| Automated test suite — SQLite mode (`npm test`) | Isolated local SQLite | **17 files, 92 tests, 92 passed, 0 failed, 0 skipped** (97.5 s) |
| `npm run build` | Development sandbox | Passed |
| `npm run scan:secrets` | Repository and working tree | No credential found |
| `npm audit --omit=dev` | Production dependencies | 0 vulnerabilities |
| Public homepage and public pages compared with the approved version | Branch and `main@966cb47` served locally with identical settings, 131 public addresses compared with `scripts/compare-public.mjs` | Homepage main content identical; see "Public site preservation" |
| Browser walk-through | Headless Chromium against the local practice server | See "Browser checks" |
| Pilot-scale measurement | Isolated local PostgreSQL, synthetic accounts | See `SECURITY_AND_PERFORMANCE.md` |

### Public site preservation

Compared against `main` at `966cb47` (the approved homepage):

- `/` and `/bn`: the main content is byte-identical after normalising the per-request release identifier. Branding, typography, animations, sections and content are unchanged.
- Header: the only differences are removed registration and portal links (the mobile menu entries **Portals**, **Admissions** and **Applicant portal**) and the account link, which now reads **Sign in** and leads to `/login`.
- Footer: the **Member portals** link was removed. No other footer change.
- `/signup`, `/portals` and their Bengali variants answer `308` and lead to `/login`.
- `/search`: the two result entries **Apply** and **Dashboard** were replaced by **Sign in**; no other result changed.
- Every other difference between the two versions was a per-request form token (CSRF nonce), which differs on every request by design.

### Browser checks

Executed with a headless Chromium at 390 px width against the local practice server:

1. `/login` renders the AI4BD identity and the "Research Lab Member Portal" heading with email, password (show/hide), sign-in and the recovery option; no registration form, social sign-in or workspace choice is present.
2. Administrator: sign-in with the one-time password → forced password change → second-factor enrolment (secret, confirmation code, eight recovery codes shown once) → `/admin` with counters computed from stored records.
3. Student provisioning through the administration form → the temporary password is displayed once.
4. Student: sign-in → forced password change → `/dashboard`.
5. All 15 lab pages answer `200` without horizontal overflow and without script errors.

Defects found by these checks and fixed before this record: the forced password-change page rendered without its form; the security page did not load the script that shows the second-factor secret; a status badge was printed as escaped markup in page headings.

## Mandatory requirements and their status

The checklist consolidates every mandatory rule stated in the brief for Phases 1–11. **Verified** means an executed test or check exists (named in the evidence column or in `TASKS.md`). **Blocked** means the requirement cannot be verified without the owner's infrastructure or decision.

| # | Requirement | Status |
| --- | --- | --- |
| 1 | Inspect GitHub, Vercel and Supabase configuration before implementing; recheck the audit finding | Verified — inspected; finding **not resolved** (`INFRASTRUCTURE.md`). Supabase could not be inspected (Blocked) |
| 2 | PostgreSQL connectivity, existing schema and migrations inspected | Verified locally on PostgreSQL; Blocked on the Supabase project |
| 3 | Development, staging and production separation | Verified finding: **none exists** on the current Vercel plan (single environment) |
| 4 | No database credential, service-role key or administrator password in the repository | Verified — secret scan clean; none was ever present |
| 5 | Compatibility with the existing Node.js architecture | Verified — same runtime, same dependency, same record store |
| 6 | No public self-registration; refused on the server and at the database write | Verified |
| 7 | Legacy routes, direct API requests and password recovery cannot bypass the invitation policy | Verified |
| 8 | Single sign-in page with the specified elements and no registration choices | Verified |
| 9 | Two roles, decided on the server; redirects to `/admin` and `/dashboard` | Verified |
| 10 | Students can never grant themselves administrative access | Verified |
| 11 | No hard-coded passwords; secure hashing; mandatory initial change; administrator MFA; recovery; session expiration and revocation; audit records | Verified |
| 12 | Administrator account `info@ai4bd.net` provisioned with a one-time password supplied privately | **Blocked** — the provisioning mechanism is verified; the live account must be created by the owner against the production database (`ADMIN_PROVISIONING.md`) |
| 13 | No automatic reset of administrator credentials during deployment | Verified — no deployment path resets credentials; the scripts refuse to reset |
| 14 | Dashboard shows actual database information with meaningful empty states and no fictional data | Verified |
| 15 | Every visible menu item leads to a working feature | Verified |
| 16 | Students cannot modify administrator-controlled fields | Verified |
| 17 | Private Supabase Storage: validation, signature check, ownership, private access, signed URLs, replacement and removal, persistence; nothing on the temporary filesystem | Verified against a stand-in Storage service; **Blocked** against the real bucket |
| 18 | Projects, task lifecycle with revision requests, administrator-controlled approval, weekly reports (Sunday 23:59 Asia/Dhaka, configurable), ten-step workflow, evidence including negative results, GitHub-link submissions with version history | Verified |
| 19 | No fabricated research outcomes, activity or statistics | Verified — the application generates none; sample data exists only in the local practice mode |
| 20 | Administrator overview counters and student management (unique temporary passwords, reset, activate, suspend, archive, CSV import) | Verified |
| 21 | Temporary credentials issued individually; existing passwords can never be retrieved; every administrative operation authorised on the server | Verified |
| 22 | Existing database entities inspected and reused; safe, backward-compatible migrations; existing data preserved | Verified — no table, column or index change |
| 23 | Row Level Security or equivalent server-side authorisation, and least-privilege database permissions | Equivalent authorisation Verified; **Blocked** for the least-privilege role on the real project (SQL provided in `MIGRATIONS.md`) |
| 24 | Announcements; timestamps stored in UTC and shown in Asia/Dhaka time; self-reported versus verified skills; existing learning platform integrated where functional; certificates only after completion and approval | Verified — no new certificate is issued by the lab |
| 25 | Unauthorised requests tested directly against protected routes and server actions; suspension ends access at once; no secret reaches the browser | Verified |
| 26 | Pilot scalability measured with synthetic accounts in an isolated environment, reported with actual numbers | Verified locally — `SECURITY_AND_PERFORMANCE.md` |
| 27 | Automated tests executed; no unexecuted test claimed as passed | Verified |
| 28 | Browser-based integration tests against staging Supabase infrastructure | **Blocked** — no Supabase credentials and no staging environment |
| 29 | Deploy to staging first; promote to production only with the owner's approval | **Blocked** — nothing deployed; promotion not requested |
| 30 | Record of completed, pending and blocked tasks | Verified — `TASKS.md` |
| 31 | Commit verified changes on `feature/private-research-portal` | Verified locally — see "Repository state"; pushing to GitHub is pending a credential |
| 32 | Declare production readiness only when every mandatory requirement is verified | Respected — **not declared** (requirements 12, 17, 23, 28 and 29 are open) |

## Blockers

1. **Supabase project not reachable.** No Supabase project reference, URL, key or connection string exists in the Vercel project, the repository or this session, and no Supabase connector is available. The project could not be inspected; nothing could be tested against it.
2. **Vercel project has no configuration.** Zero environment variables and zero integrations: the live site still reports `503` with `storage:"missing"` and `authentication:"unavailable"`. This is the finding of the previous audit, unchanged.
3. **No staging environment.** The project is on the Vercel Hobby plan, which has one production environment. A staging database needs a second (free) Supabase project and preview-scoped variables chosen by the owner. No paid service was introduced.
4. **Push credential.** The sandbox has no GitHub credential; the branch is committed locally. It can be pushed with a token (fine-grained, contents read/write, this repository only) or from the delivered bundle.
5. **Production promotion** requires the owner's explicit approval and was not attempted.

## Owner actions to reach production

1. **Supabase**: confirm the project (or create a free one), create a **private** bucket `ai4bd-private`, and optionally apply the least-privilege role statements in `MIGRATIONS.md`.
2. **Staging** (recommended): create a second free Supabase project for staging and set the variables below for the **Preview** environment only.
3. **Vercel environment variables** (`CONFIGURATION.md` lists every variable): `DATABASE_URL`, `ADMIN_EMAIL=info@ai4bd.net`, `AI4BD_SITE_URL`, `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET`; optionally `RESEND_API_KEY` and `MAIL_FROM` for email recovery.
4. **Push the branch and open the pull request** (CI runs build, SQLite tests and PostgreSQL integration tests).
5. **Staging verification**: `GET /health/ready` returns `ok:true`; sign-in works; `/signup` redirects; a direct `register` request is refused; provision a staging administrator with `npm run admin:provision`; repeat the browser walk-through; run `scripts/lab-scale.mjs` against staging with synthetic accounts and record the numbers.
6. **Production**: set the same variables for Production, provision the administrator with `npm run admin:provision` on a trusted computer and hand over the one-time password privately.
7. **Approve the promotion**, merge the pull request and confirm: `GET /health/ready` is `ok:true`, `/login` works, `/signup` leads to `/login`, the homepage is unchanged.
8. Search-engine indexing stays disabled until separately approved (`AI4BD_ENABLE_INDEXING`).

## Repository state

| Commit on `feature/private-research-portal` | Content |
| --- | --- |
| `fcfd8d9` | Platform implementation: authentication, student portal, administrator dashboard, storage adapter, scripts and tests |
| (the commit that adds this document) | Documentation: release record, task record, infrastructure verification, configuration, administrator provisioning, migrations, backup and rollback, security and performance |

Both commits together are the tree that passed every check in "Verification performed". The branch is **not yet on GitHub**: this sandbox has no GitHub credential and the GitHub connector can only write file contents submitted one by one, which does not scale to a change of this size. The branch can be pushed with a token (fine-grained, contents read/write, this repository only) or from the delivered bundle:

```bash
git fetch AI4BD-research-lab.bundle feature/private-research-portal:feature/private-research-portal
git push origin feature/private-research-portal
```

## Limitations of this record

- All measurements and browser checks were performed on the development sandbox with isolated local databases. They are not measurements of Vercel or Supabase.
- The lab interface is available in English only.
- The earlier admissions page (`/apply`) remains reachable at its address; its navigation link was removed and its submission requires an account.
