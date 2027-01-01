# Runbook

## Owner setup (one time, in order)

Nothing below was performed by this work; each step needs credentials or a paid-resource decision that belongs to the owner.

1. **Neon project** — create it in the same team/account as the Vercel project `ai4bd` (team `coonectiot`). Region: choose the one closest to the function region `lhr1` (Neon `aws-eu-west-1`) or change the function region in `vercel.json` to match the database. Enable branch protection if the plan allows.
2. **Import data** (if the old deployment's data is wanted) — follow [DATABASE_MIGRATION.md](DATABASE_MIGRATION.md#migrating-the-existing-production-data).
3. **Vercel → Settings → Environment Variables** (Production and Preview):

   | Key | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon pooled connection string (`postgres://…-pooler.…/neondb?sslmode=require`) |
   | `ADMIN_EMAIL` | the administrator's address (lower-case) |
   | `AI4BD_SITE_URL` | `https://<production domain>` (Preview: the production origin is acceptable) |
   | `CRON_SECRET` | `openssl rand -hex 32` |
   | `RESEND_API_KEY`, `MAIL_FROM` | **or** `NEON_AUTH_BASE_URL` — one email route |

4. **Vercel → Settings → Node.js Version**: `24.x` (matches `engines` and `.nvmrc`).
5. **GitHub → Settings → Secrets and variables → Actions → Variables**: `AI4BD_SITE_URL = https://<production domain>` so the readiness check runs on pushes to `main`.
6. **Push the branch** — from the delivered bundle:
   ```bash
   git clone https://github.com/connectiot-org/AI4BD.git && cd AI4BD
   git fetch /path/to/ai4bd-release.bundle release/production-hardening:release/production-hardening
   git push origin release/production-hardening
   ```
   Then open the pull request `release/production-hardening` → `main` and wait for the `verify`, `postgres` and `production-readiness` checks.
7. **Preview check** — every push to the branch builds a preview (Vercel comments its URL on the pull request). Preview deployments are protected by **Vercel Authentication** by default, so an unauthenticated client — including `npm run check:live` — receives a login redirect and the checker reports `protected by Vercel Authentication` (exit code 2). Verify the preview with an authorised client instead:
   ```bash
   vercel curl https://<preview-url>/health/ready      # requires a Vercel CLI login with access to the team
   ```
   On a preview without `DATABASE_URL` the expected answer is `503` with `missing` naming the variable; once the variables from step 3 exist, `200`, `schema: "current"`, `missing: []`, and `release` equal to the first seven characters of the pushed commit.
8. **Merge and verify production** with the same command against the production URL.
9. **Only after explicit approval**: set `AI4BD_ENABLE_INDEXING=true` on Production and redeploy.

## Daily checks

- `GET /health/ready` → `200`, `schema: "current"`, `missing: []`, `release` equals the deployed commit.
- Function logs: no `request_failed` spikes; `mail_provider_rejected` / `mail_provider_unreachable` absent; `assistant_request` with `outcome` other than `ok` rare; `counter_failed` absent.
- Cron: `GET /api/cron` invoked once a day (Vercel dashboard → Cron Jobs); response `200`.

## Backup and restore

- **Built-in**: Neon point-in-time restore / branch protection (owner enables; retention depends on plan).
- **Logical dumps**: daily `pg_dump --no-owner --no-privileges -Fc -f ai4bd-$(date +%F).dump "$DATABASE_URL_UNPOOLED"`, encrypted at rest, kept 30 days. Store outside the database account's credentials.
- **Quarterly restore drill**: restore the latest dump into a scratch Neon branch (`pg_restore -d <scratch-url> ai4bd-<date>.dump`), run the verification query (`SELECT kind, count(*) FROM ai4bd_records GROUP BY kind`) and compare with the source, open the readiness endpoint of a preview pointed at the scratch branch, then delete the scratch branch. Record the date and result in this document.
- Last drill performed: **none yet** (database not provisioned for the team project).

## Incident procedures

| Symptom | Check | Action |
| --- | --- | --- |
| `/health/ready` → `503` with `missing` entries | Vercel environment variables for the deployment's environment | add the named variables, redeploy; never paste values into tickets or logs |
| `storage: "unavailable"` | Neon console: project active, not suspended, connection string current, region reachable | fix the database or credentials; the site keeps serving static pages with a notice |
| `schema: "outdated"` | a deployment with newer code ran against an older database, or a migration failed | redeploy the previous commit; investigate the start-up error in the function logs before retrying |
| Sign-in codes not arriving | logs for `mail_provider_rejected` / `mail_provider_unreachable`; provider dashboard | fix the provider key, sender domain or quota; users can still use recovery codes once delivery works — there is no bypass |
| `assistant_request outcome: provider_error / unreachable` | provider status; `AI4BD_AI_*` settings | the assistant returns `502`/`503` with a retry message; it never invents answers; lower `AI4BD_AI_DAILY_LIMIT` if spend is a concern |
| `counter_failed` | database connectivity | page views still render; counts for the Insights page may be low for that period |
| Suspicious activity on an account | member → Security: sessions list, "Sign out everywhere"; administrator → Access & mail | rotate the password (revokes all sessions), review `access_denied` events by route (identifiers are redacted) |

## Rollback

1. Vercel → Deployments → promote the previous production deployment (no rebuild).
2. Confirm `/health/live` reports the previous commit and `/health/ready` is `200`.
3. Database migrations in this release are additive (indexes, version record); a rollback of code does not require a database rollback. Never roll back by deleting records.

## Secret rotation

| Secret | Rotation |
| --- | --- |
| `CRON_SECRET` | generate a new value, update Production and Preview, redeploy; the old value stops working immediately |
| `RESEND_API_KEY` | create a new key in Resend, update the variable, redeploy, revoke the old key |
| `DATABASE_URL` | rotate the Neon role password, update the variable, redeploy |
| `ADMIN_EMAIL` | change only with a handover: the new address must register and be assigned the administrator role by the current administrator first |

## Release checklist

- [ ] `npm run build`, `npm test`, `npm run test:pg`, `npm run scan:secrets`, `npm audit --audit-level=high` all pass in CI
- [ ] `npm run check:live -- --url <production> --sha <commit>` → `ready`, release matches
- [ ] `/health/ready` → `200`, `schema: "current"`, `missing: []`
- [ ] Restore drill recorded within the last quarter
- [ ] Release report signed with **GO**
