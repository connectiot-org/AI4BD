# Research lab — backup and rollback

Nothing in this release changes production. These procedures are for the owner, to use once the platform is configured and before it is promoted.

## What needs backing up

| Data | Where | How |
| --- | --- | --- |
| All application records: accounts, credentials (hashes), sessions, audit trail, every lab record | PostgreSQL table `ai4bd_records` (plus its two indexes) | `pg_dump` (below) and the automatic backups Supabase keeps for the project (check the retention for your plan under **Database → Backups** in the Supabase dashboard) |
| Private files: profile photos, internship documents, research evidence | Storage bucket `ai4bd-private` | Supabase dashboard or Storage API; the bucket is private so downloads need the service-role key (keep it on the server side) |
| Configuration | Vercel environment variables | Keep a copy of the variable **names** in a password manager; never store the values in the repository |
| Second-factor recovery codes | Administrator's custody | Eight one-time codes shown once at enrolment; there is no copy in the database |

## Manual database backup

Run from a trusted computer with `pg_dump` (PostgreSQL 15 or later):

```bash
pg_dump "<the DATABASE_URL of the project>" \
  --format=custom --no-owner --no-privileges \
  --file=ai4bd-$(date +%F).dump
```

The dump contains password hashes and private student data: store it encrypted and delete copies that are no longer needed. A restore into a local PostgreSQL for inspection:

```bash
pg_restore --dbname=ai4bd_inspect --no-owner --no-privileges ai4bd-2027-01-01.dump
```

Never restore into the production database without a plan that preserves records written after the backup.

## Application rollback

The release is deployed from the `main` branch through Vercel.

| Situation | Procedure |
| --- | --- |
| A defect is found in the new release | Vercel → project `ai4bd` → **Deployments** → open the last known-good deployment (`dpl_CHv5hq5m…`, commit `966cb47`) → **Promote to production**. Traffic returns to the previous code in one step; no database change is needed. |
| The configuration must be removed | Delete the environment variables in Vercel and redeploy. The site then answers with the explicit "storage missing" readiness response instead of failing silently. |

The previous release ignores the lab records (new `kind` values), so running the old code against the new data is safe.

## Data rollback (only when intended)

The lab adds rows; it never rewrites existing records. Removing the laboratory data is deliberate and irreversible — take a backup first and perform it in a maintenance window:

1. **Suspend writes**: set the Vercel deployment protection or pause the project so nobody can sign in.
2. **Export** the records you may need again (student records, reports, submissions) with a `SELECT` filtered by `kind`.
3. **Delete the lab records** with the statement in `MIGRATIONS.md` → Rollback.
4. **Delete student accounts** created for the lab, if required: `account`, `credential`, `session` and `otp` rows whose `owner` is the student's address. Do this only for addresses that did not exist before the lab (the administrator's provisioning log lists them); never delete records of members who existed earlier.
5. **Empty the storage bucket** `ai4bd-private` in the Supabase dashboard.
6. Redeploy and verify `GET /health/ready`.

## Rollback of a single change

Every administrative operation is recorded in **Administration → Audit history** (actor, action, target, time in Dhaka time). Use it to identify the exact change to undo; the interface never edits or deletes audit entries.
