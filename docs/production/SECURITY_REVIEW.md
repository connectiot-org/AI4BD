# Security Review

Scope: branch `release/production-hardening` (`c11d9c7` → `67f7d6f`). Method: code review of the request path, action handler, identity module, learning actions and rendering; negative tests written from the RBAC matrix; browser checks; dependency and secret scans. No vulnerability is claimed below without a test, a measurement or a code reference.

## 1. Authentication and sessions

| Control | Implementation | Evidence |
| --- | --- | --- |
| Password hashing | scrypt (N=32768, r=8, p=3) with per-account salt; versioned credentials | `src/identity.mjs`; `site.test.mjs` "Existing password hashes work…" |
| Session tokens | random 256-bit, stored as SHA-256, 7-day expiry, `HttpOnly; SameSite=Lax; Secure` on hosted deployments, rotated on sign-in | `hosted.test.mjs` cookie assertions |
| Recovery codes | 8 digits, hashed, single use, 5 attempts, 10 minutes, per-IP and per-address quotas | `workspaces.test.mjs` "Only current recovery challenges work…" |
| Password change | revokes every session and outstanding code, clears the cookie | `authorization.test.mjs` |
| Username login | optional, unique, no code on password change | `workspaces.test.mjs` |
| Takeover protection | staff-assigned addresses cannot be claimed through open registration; `reserved` check | `workspaces.test.mjs` "Reserved roles and invitations cannot be claimed…" |
| Email verification | required before applications, enrolment and invitation acceptance on hosted deployments | `hosted.test.mjs` (PostgreSQL) |
| Rate limiting | per-IP and per-account quotas on sign-in, codes, applications, assistant | `identity.mjs`, `actions.mjs` |

Remaining risk: registration signs the member in before the mailbox is verified. The gate protects submissions, not the session itself.

## 2. Authorisation (server-enforced)

Every action passes through `perform()` in `src/actions.mjs`, which resolves the role from the database (`roleFor`) and checks it before any read or write. The browser never decides.

| Role | May | Is refused (tested) |
| --- | --- | --- |
| Anonymous | public pages, registration, recovery, sign-in, enquiries with consent | `lms.*` → 401; member pages render the sign-in form |
| Student | own applications, enrolments, bookings, profile, notifications | other members' enrolments (404/403); `review`, `decision`, `lms.access/issue/settings/company/teamCopy`; `role`, `cohort`, `retry`; `/admin` |
| Instructor | lessons and marking for own courses; own drafts | `lms.access`, `lms.issue`, `lms.settings`, `lms.company`, `lms.teamCopy`; `cohort`, `role`; `/admin` |
| Editor | content, tracks | `role`, `retry`, `cohort`; `/admin/learning` |
| Reviewer | review applications assigned to them | unassigned `review`, `decision`, `assign` |
| Mentor | feedback on assigned applicants | unassigned `feedback`, `assessment`, `decision` |
| Partner | partnership inbox tickets | contact-type tickets (404) |
| Business manager | own organisation's seats | another organisation's workspace, invitations, removal, renewal, managers (403) |
| Director | learning administration, admissions decisions, content | `role`, `retry` |
| Administrator | everything above plus roles and mail retries | — |

Tests: `tests/authorization.test.mjs` (5 tests, ~60 assertions), `tests/site.test.mjs` role checks, `tests/learning.test.mjs` isolation and invitation tests.

## 3. Request validation

- `POST /actions` requires `Content-Type: application/json`, the `X-AI4BD: 1` marker and a same-origin `Origin` or `Sec-Fetch-Site` (415 / 403).
- Body limit 128 KB (413), malformed JSON (400), field length and type validation (400), `GET /actions` (404), unsupported methods (405).
- Return routes (`next`) are normalised with `returnPath()`; `//evil.example` stays on-site (`authorization.test.mjs`).

## 4. Output encoding and browser security

- All dynamic text passes through `esc()`; lesson bodies, names, titles and summaries are escaped (`authorization.test.mjs`).
- Stored URLs are validated when saved and again at render time (`safeUrl`); unsafe values render as inert text.
- Error pages carry no canonical, hreflang or Open Graph tags.
- Headers on every response: `Content-Security-Policy` (existing), `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `X-Request-Id`, `Cache-Control: private, no-store` on private and health responses.
- Browser sweep: 75 loads with no console errors; no third-party scripts.

## 5. Secrets and data exposure

- Readiness and liveness expose variable names and states only; the hosted test asserts the response contains no connection string, mailbox, key or cron secret.
- Logs never include passwords, cookies, mailbox addresses, API keys, prompt text or student records (`hosted.test.mjs`, `assistant-budget.test.mjs`).
- Secret scanner: clean. `npm audit`: 0 vulnerabilities. Single runtime dependency.
- The assistant sends only the lesson body or a drafting instruction plus the member's prompt — never grades, answer keys, submissions or other members' data (`assistant.test.mjs` asserts `HIDDEN` and private names are absent from the request).

## 6. Privacy

- Minimum data in notifications and logs; certificate verification pages disclose only the title, date and (optionally) the name.
- Member-only records are `noindex`; public indexing is off until approved.
- Email content is stored in-app for the member only; delivery goes through the configured provider.

## 7. Findings closed in this branch

| Finding | Severity | Resolution |
| --- | --- | --- |
| Unverified email could apply or enrol | P0 | PRD-01 |
| No negative authorisation coverage | P1 | SEC-01 |
| No render-time URL backstop | P2 | SEC-02 |
| Missing framing / cross-origin headers | P2 | SEC-04 |
| Error pages indexed with canonical tags | P3 | SEC-03 |
| No secret scanning in CI | P1 | SEC-05 |
| Cron secret compared without constant time, optional | P1 | INF-07 |

## 8. Open items

- Production load and penetration testing (not performed; see PERFORMANCE_REPORT and ISSUES SEC-07).
- Retired deployment `ai4bd.vercel.app` still public in another account (REL-06).
- Dependency on a single global write lock is a design constraint, not a vulnerability (DB-05).
