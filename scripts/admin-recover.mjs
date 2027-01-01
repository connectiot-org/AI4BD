// Owner-run recovery for the administrator account when the password is lost or
// the authenticator device is unavailable. Never runs automatically.
//
//   ADMIN_EMAIL=... DATABASE_URL=postgres://... node scripts/admin-recover.mjs password
//   ADMIN_EMAIL=... DATABASE_URL=postgres://... node scripts/admin-recover.mjs mfa
//
// `password` issues a new one-time password (must be changed at the next
// sign-in) and signs the administrator out everywhere. `mfa` removes the
// second factor so a new device can be enrolled after the next sign-in.
// Only the administrator account is ever touched; student accounts are
// managed in the application.
import { database, enabled, close, cfg, hash, write, live } from '../src/db.mjs'
import { encode } from '../src/identity.mjs'
import { tempPassword } from '../src/lab-auth.mjs'

const mode = process.argv[2]
if (!['password', 'mfa'].includes(mode)) {
  console.error('Usage: node scripts/admin-recover.mjs password|mfa')
  process.exit(2)
}
if (!enabled) throw new Error('Set DATABASE_URL to the PostgreSQL database first.')
if (live) throw new Error('Run this script on a trusted computer, not inside the hosting environment.')
if (!cfg.admin) throw new Error('Set ADMIN_EMAIL to the administrator address.')
const key = hash(cfg.admin)
const { read } = await database()
const account = await read.get('account', key)
if (!account) {
  console.log('No administrator account exists for ' + cfg.admin + '. Use npm run admin:provision. Nothing was changed.')
  await close()
  process.exit(0)
}
if (mode === 'password') {
  const password = tempPassword()
  await write(async (db) => {
    const current = await db.get('account', key)
    if (!current) throw new Error('The administrator account disappeared. Nothing was changed.')
    await db.set('credential', key, await encode(password), cfg.admin)
    await db.set('account', key, { ...current, mustChangePassword: true }, cfg.admin)
    for (const row of await db.list('session', cfg.admin)) await db.del('session', row.id)
    await db.log(cfg.admin, 'Administrator password recovered by the owner', 'self')
  })
  console.log('A new one-time password was set for ' + cfg.admin + '; all sessions were signed out.')
  console.log('One-time password (shown once, not stored): ' + password)
  console.log('Sign in at /login and set a new password when prompted. Delete this output afterwards.')
} else {
  await write(async (db) => {
    const current = await db.get('account', key)
    if (!current) throw new Error('The administrator account disappeared. Nothing was changed.')
    const { mfa, ...rest } = current
    await db.set('account', key, rest, cfg.admin)
    for (const row of await db.list('session', cfg.admin)) await db.del('session', row.id)
    await db.log(cfg.admin, 'Administrator second factor reset by the owner', 'self')
  })
  console.log('The second factor was removed for ' + cfg.admin + '. Sign in with the password and enrol a new device.')
}
await close()
