# Administrator provisioning and account lifecycle

Applies to the single Administrator account (`ADMIN_EMAIL`). Student accounts are provisioned by the administrator inside the application (see "Student accounts" below).

## 1. Create the administrator (once)

Run the script on a trusted computer with the production database reachable. It refuses to run inside the hosting environment and never changes an existing administrator.

```bash
ADMIN_EMAIL=info@ai4bd.net \
DATABASE_URL='postgresql://<user>:<password>@db.<project-ref>.supabase.co:5432/postgres' \
npm run admin:provision
```

Output (shown once, never stored):

```
Administrator account created for info@ai4bd.net
One-time password (shown once, not stored): XXXX-XXXX-XXXX-XXXX
Sign in at /login, set a new password, then enrol an authenticator app. Delete this output afterwards.
```

- The password is generated locally (16 unambiguous characters) and only a scrypt hash is stored.
- Running the script again prints `An administrator account already exists … Nothing was changed.`
- Nothing is hard-coded and nothing is reset automatically during deployment.

## 2. First sign-in (mandatory steps)

1. Open `https://ai4bd-gamma.vercel.app/login` and sign in with the one-time password.
2. The session is **restricted**: every page and action is refused until a new password is set (`/account/security?required=1`). The new password must differ from the temporary one and have at least 15 characters.
3. enrol an authenticator app (TOTP: Google Authenticator, Authy, 1Password…) at `/account/security?mfa=1`. Enter the six-digit code to confirm. **Eight one-time recovery codes are displayed once** — store them safely; only their hashes are kept.
4. From then on every administrator sign-in needs password **and** a current code (or a recovery code). Each code works once per 30-second step; the pending sign-in expires after five minutes.

The one-time password must reach the administrator through an approved private channel (for example a sealed message or an in-person handover), never through a commit, issue, pull request or chat log.

## 3. If the administrator cannot sign in

| Situation | Action |
| --- | --- |
| Authenticator device lost | Use a recovery code at the second-factor prompt. |
| All recovery codes used | The owner runs `npm run admin:recover -- mfa` on a trusted computer with database access. It removes the second factor from the administrator account, signs out every administrator session and records the action in the audit trail. Sign in with the password and enrol a new device. |
| Password forgotten | Use **Forgot password?** on the sign-in page when a mail provider is configured. Otherwise the owner runs `npm run admin:recover -- password` on a trusted computer with database access: a new one-time password is issued (shown once, must be changed at the next sign-in), every administrator session is signed out and the action is recorded in the audit trail. The second factor, if enrolled, remains required. |
| Temporary password compromised before first sign-in | The forced change at first sign-in limits exposure. If it was already used, change the password from Account → Security, which signs out every device. |

Administrator passwords cannot be reset from the administration panel (the endpoint refuses it), and the administrator account cannot be suspended from the panel.

## Student accounts (in the application)

Sign in as the administrator and open **Administration → Students**.

| Action | Behaviour |
| --- | --- |
| **Add a student** | Creates the account with a unique temporary password, shown **once** to the administrator. The address is marked verified (the administrator confirmed the candidate), and the student must change the password at first sign-in. |
| **Import from CSV** | Columns `email, name, studentId, team, supervisor, duration` (last four optional), at most 60 rows. Every row is validated; rejected lines are reported with their line number and create nothing. Temporary passwords for the created rows are shown once. |
| **Reset password** | Issues a new temporary password (shown once) and signs the student out everywhere. Existing passwords can never be retrieved — only hashes are stored. |
| **Suspend** | Ends all active sessions immediately; the student cannot sign in or recover the password until reactivated. |
| **Archive** | Same as suspension, meant for interns who have left. Records are kept. |
| **Activate** | Restores access. |
| Record fields (student ID, name, team, supervisor, duration, joining date) | Administrator-controlled. Students can never change them. |

Temporary passwords must be issued to each student individually through a private channel. The list is displayed once and is not stored anywhere in the application; the audit history records that a password was issued, never the password itself.

## Local preview

```bash
ADMIN_EMAIL=admin@example.test npm run admin:provision   # local practice database
ADMIN_EMAIL=admin@example.test npm run lab:demo          # two sample students and sample records
```
