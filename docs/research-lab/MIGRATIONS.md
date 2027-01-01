# Research lab — database changes and migration plan

## What already existed (inspected first)

| Structure | Use |
| --- | --- |
| Table `ai4bd_records(kind, id, owner, body, changed)` with primary key `(kind, id)` and indexes `ai4bd_owner (kind, owner, changed)`, `ai4bd_changed (kind, changed)` | Every record of the application, including accounts, credentials, sessions, one-time codes, audit entries and all lab data |
| Schema version 1 | Applied by idempotent migrations at start (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`); no unfinished migration was found |
| scrypt credentials, hashed session tokens, one-time recovery codes | Existing identity system, reused unchanged |

## What this release adds

**No new table, column or index is introduced.** The lab uses the existing record store with new `kind` values. Existing records are never rewritten by the lab code, so the change is backward compatible: an older deployment ignores the new kinds.

| Kind | Key | Owner | Notes |
| --- | --- | --- | --- |
| `labStudent` | `sha256(email)` | student | Administrator-controlled record: student ID, name, team, supervisor, duration, joining date, status |
| `labStudentId` | student ID | — | Uniqueness of student IDs through the primary key |
| `labProfile` | `sha256(email)` | student | Student-editable profile |
| `labSkill` | `sha256(email|skill)` | student | Self-reported level, optional administrator verification |
| `labProject` | `PRJ-<random>` | — | Includes the ten workflow milestones and the member list |
| `labMember` | `sha256(project|email)` | student | Project assignment |
| `labTask` | `TSK-<random>` | student | Lifecycle with history |
| `labReport` | `sha256(email|week)` | student | One weekly report per student and week, with review history |
| `labSubmission` | `SUB-<random>` | student | GitHub repository submissions with versions |
| `labExperiment`, `labIdea` | random | student | Experiments (including negative results) and research ideas |
| `labPublication`, `labDataset`, `labResource`, `labAnnouncement`, `labMeeting`, `labTeam` | random | administrator or none | Laboratory content |
| `labDocument`, `labFile` | `FILE-<random>` | student | Private file metadata; bytes are in object storage |
| `labActivity`, `labReminder` | hash or random | student | Activity feed and reminder de-duplication |
| `labAudit` | random | actor | Administrative audit trail |

Account records gain optional fields (`mustChangePassword`, `mfa`, `lab`); session records gain the restriction flags (`mustChange`, `mfaRequired`, `mfaPending`). Unknown fields are ignored by older code.

## Row Level Security and least privilege

The application does not use Supabase client libraries or the anon key in the browser. It connects to PostgreSQL directly, with a single server-side role, through the Supabase pooler. **Supabase Row Level Security therefore does not apply to these tables**: RLS policies are evaluated by Supabase's data API (`supabase-js` / PostgREST), not by a direct PostgreSQL role that owns or has full rights on the table. The equivalent protection required by the brief is enforced on the server:

- Every lab operation is dispatched through one function that resolves the role from stored records (never from the request) and checks ownership of the record inside the same transaction that writes it.
- The database role never reaches the browser; only the service-role key for **Storage** is used, and only on the server.
- Students can read and change only rows they own; the administrator acts on everything; anonymous requests are refused before any read.

Least-privilege database setup (to be executed once by the owner in the Supabase SQL editor — **not executed in this release because no Supabase access is available**):

```sql
-- A dedicated schema and role for the application. The role can use only its own
-- table; it cannot read auth, storage or other schemas.
create schema if not exists ai4bd_app;
create role ai4bd_app login password '<replace-with-a-generated-password>';
grant usage on schema ai4bd_app to ai4bd_app;
alter role ai4bd_app set search_path = ai4bd_app;
-- Move the application table into the schema (no data change):
alter table public.ai4bd_records set schema ai4bd_app;
alter index public.ai4bd_owner set schema ai4bd_app;
alter index public.ai4bd_changed set schema ai4bd_app;
alter table ai4bd_app.ai4bd_records owner to ai4bd_app;
alter index ai4bd_app.ai4bd_owner owner to ai4bd_app;
alter index ai4bd_app.ai4bd_changed owner to ai4bd_app;
revoke all on ai4bd_app.ai4bd_records from public;
```

The connection string for `DATABASE_URL` then uses the `ai4bd_app` role. The idempotent start-up migrations keep working because the role owns the table and the indexes. If the table does not exist yet, create it first by starting the application once with the owner role, then apply the statements above.

## Rollback

The lab adds rows only. Rolling back the application to the previous release leaves these rows in place and unused. To remove the lab data deliberately (irreversible), delete the rows of the kinds listed above in a maintenance window after a backup:

```sql
delete from ai4bd_records where kind in ('labStudent','labStudentId','labProfile','labSkill','labProject','labMember',
  'labTask','labReport','labSubmission','labExperiment','labIdea','labPublication','labDataset','labResource',
  'labAnnouncement','labMeeting','labTeam','labDocument','labFile','labActivity','labReminder','labAudit');
```

Student accounts created by the administrator (`account`, `credential`, `session` rows for their addresses) are kept unless removed separately; see `BACKUP_ROLLBACK.md` for the full procedure. Private files in the storage bucket `ai4bd-private` are removed through the Supabase dashboard.
