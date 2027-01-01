# Research lab — security and performance

Everything marked **Verified** was checked by an executed test (`tests/lab.test.mjs`, `tests/lab-hosted.test.mjs`, `tests/storage.test.mjs`, `tests/totp.test.mjs`, and the existing suites) or by a request against a running instance during this release. Nothing below rests on reading the code alone.

## Authentication and authorisation

| Requirement | How it is enforced | Evidence |
| --- | --- | --- |
| No public self-registration | The `register` action is refused with `403` before storage is consulted and again inside the transaction that would write records, on every hosted deployment; the local practice mode is the only exception | **Verified** — `lab-hosted.test.mjs` (hosted without storage), `workspaces.test.mjs`, `tour.test.mjs`, `hosted.test.mjs` (PostgreSQL) |
| Legacy routes cannot bypass the policy | `/signup`, `/portals` and their Bengali variants redirect (`308`) to `/login`; the sign-in page has no registration form, social sign-in or workspace choice | **Verified** — `site.test.mjs`, `workspaces.test.mjs`, `lab-hosted.test.mjs` |
| Password recovery cannot create or restore accounts | Recovery codes are refused for suspended interns and only ever lead to a password change for an existing account; recovery never grants a role | **Verified** — `lab.test.mjs` (suspension), `authorization.test.mjs` |
| Roles decided on the server | The role comes from the stored account (`ADMIN_EMAIL`) and the `labStudent` record; no request field can change it. A student submitting `role`, `studentId`, `status` or the administrator's address is refused with `400`; a student calling an administrative action is refused with `403` | **Verified** — `lab.test.mjs` |
| Students cannot grant themselves administrative access | Role grants (`role` action, `mfa` setup, password resets, status changes) are administrative actions refused to students; the legacy `role` grant is refused with `403` | **Verified** — `lab.test.mjs` |
| Mandatory initial password change | Provisioned accounts carry `mustChangePassword`; the session is restricted until the change, every other page redirects to the security page and every other action is refused with `403`; the new password must differ from the temporary one | **Verified** — `lab.test.mjs`; browser walk-through |
| Administrator second factor | TOTP (RFC 6238, SHA-1, 30 s, 6 digits, ±1 step), replay protection per step, eight one-time recovery codes stored hashed, pending sign-in expires after five minutes and can do nothing except complete the step | **Verified** — `totp.test.mjs` (RFC vectors), `lab.test.mjs` (enrolment, replay, recovery once, pending restrictions); browser walk-through |
| Session expiration and revocation | Sessions last seven days; password changes and resets sign out every device; a suspended or archived intern loses access at once, including live sessions | **Verified** — `lab.test.mjs`, `authorization.test.mjs` |
| Rate limits | Sign-in: 10 attempts per account and 60 per address per 15 minutes; second factor: 10 attempts per 5 minutes; the limit is hit by the lab suite itself and is asserted | **Verified** — `authorization.test.mjs`, `lab.test.mjs` |
| Audit trail | Every administrative operation writes an audit record (actor, action, target, time); credentials, hashes and recovery codes never appear in it | **Verified** — `lab.test.mjs` |
| Private files | Uploads need a session and the same-origin marker; the type is decided from the file signature; ownership is checked on every read and removal; files of one student are invisible to another (`404`); administrator-issued documents cannot be removed by students | **Verified** — `lab.test.mjs`, `storage.test.mjs` |
| Nothing secret reaches the browser | The service-role key is used only on the server for Storage; downloads are served through the server after an ownership check; readiness and error responses contain no values | **Verified** — `storage.test.mjs`, `lab-hosted.test.mjs`, `hosted.test.mjs` |
| Fail closed without infrastructure | A hosted deployment without database or storage refuses registration (`403`), refuses every lab action with an explicit error, never reports success, and readiness reports `fileStorage:"unavailable"` | **Verified** — `lab-hosted.test.mjs` |

## Known limitations

- The lab interface is in English; the public site and the sign-in page remain bilingual (English and Bengali).
- The previous public **admissions** page (`/apply`) and the legacy member areas (`/student`, `/workspace/*`, `/teaching`, `/business`) still exist in the code base for accounts created before this release. They now lead to the single sign-in page for everyone; new accounts are created only by the administrator for the lab.
- `/apply` is still reachable by its address (it was not removed); its mobile navigation link was removed with the other registration links. Its submission requires an account, which can no longer be created publicly.
- Staging and production share one environment on the current Vercel plan; a real staging infrastructure test was therefore not possible (see `RELEASE.md`).

## Performance measurement (local, synthetic)

Measured with `scripts/lab-scale.mjs` on the development sandbox: Node.js 24, an embedded PostgreSQL 19.0 in the same machine, server and client in the same process, synthetic accounts only. These numbers describe this machine and this database; they are **not** a measurement of the Vercel deployment, which has no database configured yet.

| Data set | Measurement | Result |
| --- | --- | --- |
| 250 students · 1 000 tasks · 2 000 weekly reports · 10 projects | Student sign-in (password hash verification and session) | p50 185 ms · p95 235 ms (10 samples) |
| same | Student dashboard (8 record lists, rendered) | p50 38 ms · p95 46 ms (10 samples) |
| same | Student task list | p50 23 ms (5 samples) |
| same | Administrator overview (counters over all records) | p50 56 ms (3 samples) |
| same | Administrator student list, 25 of 250 rows from the database | p50 9 ms (3 samples) |
| same | 10 signed-in students requesting the dashboard concurrently | 200 requests in 0.9 s ≈ **225 requests/s**, p50 42 ms, p95 64 ms, 0 errors |
| 500 students · 2 000 tasks · 4 000 weekly reports · 20 projects | Student sign-in | p50 183 ms · p95 255 ms (10 samples) |
| same | Student dashboard | p50 30 ms · p95 42 ms (10 samples) |
| same | Student task list | p50 14 ms (5 samples) |
| same | Administrator overview | p50 107 ms (3 samples) |
| same | Administrator student list, 25 of 500 rows from the database | p50 9 ms (3 samples) |
| same | 10 signed-in students requesting the dashboard concurrently | 200 requests in 0.9 s ≈ **228 requests/s**, p50 42 ms, p95 60 ms, 0 errors |

Doubling the data set left the student pages at the same latency; only the administrator overview, which counts every record, roughly doubled (56 → 107 ms). Administrator lists are paginated in the database (25 rows per page); the list endpoints do not load whole tables. Seeding took 92 s for 250 accounts and 183 s for 500, because each password hash is computed with scrypt — intentional, and the reason account creation is an administrative operation.

A staging load test on the real infrastructure could not be run: see `RELEASE.md`.
