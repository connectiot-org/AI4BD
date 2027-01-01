// Provisions the administrator account with a one-time password.
//
//   ADMIN_EMAIL=info@ai4bd.net DATABASE_URL=postgres://... node scripts/provision-admin.mjs
//
// Run it on a trusted computer against the project database. It never changes an
// existing administrator account and never prints anything other than the
// one-time password, which must be changed at the first sign-in (multi-factor
// authentication is enrolled immediately afterwards).
import { database, enabled, close, cfg, hash, write, live } from '../src/db.mjs'
import { encode } from '../src/identity.mjs'
import { tempPassword } from '../src/lab-auth.mjs'

if (!enabled) throw new Error('Set DATABASE_URL to the PostgreSQL database before provisioning.')
if (live) throw new Error('Run this script on a trusted computer, not inside the hosting environment.')
if (!cfg.admin) throw new Error('Set ADMIN_EMAIL to the administrator address.')
const key = hash(cfg.admin)
const { read } = await database()
if ((await read.get('account', key)) || (await read.get('credential', key))) {
  console.log('An administrator account already exists for ' + cfg.admin + '. Nothing was changed.')
  await close()
  process.exit(0)
}
const password = tempPassword()
await write(async (db) => {
  // Repeated inside the transaction so two simultaneous runs cannot both succeed.
  if ((await db.get('account', key)) || (await db.get('credential', key)))
    throw new Error('An administrator account already exists. Nothing was changed.')
  const now = Date.now()
  await db.set('account', key, { createdAt: now, verifiedAt: now, mustChangePassword: true, lab: 'admin' }, cfg.admin)
  await db.set('credential', key, await encode(password), cfg.admin)
  await db.log(cfg.admin, 'Administrator account provisioned', 'self')
})
console.log('Administrator account created for ' + cfg.admin)
console.log('One-time password (shown once, not stored): ' + password)
console.log('Sign in at /login, set a new password, then enrol an authenticator app. Delete this output afterwards.')
await close()
