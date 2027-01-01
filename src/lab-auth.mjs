import { randomInt, randomBytes } from 'node:crypto'
import { cfg, hash, check } from './db.mjs'
import { encode } from './identity.mjs'
import { generateSecret, uri as authenticatorUri } from './totp.mjs'
import { kinds, audit, email, text, studentIdPattern, roleStudent, isAdmin, statuses, date, dhakaDate, oneOf } from './lab-data.mjs'

// Account provisioning and administrator multi-factor authentication.
// Passwords are generated, shown once and stored only as scrypt hashes.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function tempPassword() {
  const group = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')
  return [group(), group(), group(), group()].join('-')
}
export const recoveryCodes = () =>
  Array.from({ length: 8 }, () => randomBytes(5).toString('hex').toUpperCase().replace(/^(.{5})/, '$1-'))
export async function revokeSessions(db, address) {
  for (const row of await db.list('session', address)) await db.del('session', row.id)
  for (const row of await db.list('otp', address)) await db.del('otp', row.id)
}
// Administrator-only. Runs inside a write transaction; returns the temporary password once.
export async function provisionStudent(db, fields, actor) {
  check(isAdmin(actor), 'Administrator access required.', 403)
  const address = email(fields.email),
    key = hash(address),
    studentId = text(fields.studentId, 25, 'Student ID').toUpperCase(),
    name = text(fields.name, 110, 'full name')
  check(studentIdPattern.test(studentId), 'Student ID: 3–25 capital letters, digits or dashes.')
  check(address !== cfg.admin, 'The administrator address cannot be provisioned as a student.')
  check(!await db.get('account', key) && !await db.get('credential', key) && !await db.get(kinds.student, key), 'An account already exists for ' + address + '.', 409)
  check(!await db.get(kinds.studentId, studentId), 'Student ID ' + studentId + ' is already assigned.', 409)
  const temporary = tempPassword(),
    now = Date.now()
  await db.set('account', key, { createdAt: now, verifiedAt: now, mustChangePassword: true, lab: 'student' }, address)
  await db.set('credential', key, await encode(temporary), address)
  await db.set(kinds.student, key, {
    studentId, email: address, name, role: roleStudent, status: 'Active',
    joined: fields.joined ? date(fields.joined, 'joining') : dhakaDate(now),
    duration: text(fields.duration, 60, 'internship duration', false),
    supervisor: text(fields.supervisor, 110, 'supervisor', false),
    team: fields.team ? text(fields.team, 80, 'team', false) : '',
    createdAt: now, createdBy: actor,
  }, address)
  await db.set(kinds.studentId, studentId, { email: address }, address)
  await db.set(kinds.profile, key, { name }, address)
  await audit(db, actor, 'Student account provisioned', studentId, address)
  return { address, studentId, password: temporary }
}
export async function setStudentStatus(db, record, status, actor) {
  check(isAdmin(actor), 'Administrator access required.', 403)
  oneOf(status, statuses.student, 'status')
  if (record.status === status) return
  await db.set(kinds.student, record.id, { ...record, status }, record.owner)
  if (status !== 'Active') await revokeSessions(db, record.owner)
  await audit(db, actor, 'Student account ' + status.toLowerCase(), record.studentId)
}
// A new temporary password for a student. The existing password is never readable.
export async function resetStudentPassword(db, record, actor) {
  check(isAdmin(actor), 'Administrator access required.', 403)
  const temporary = tempPassword(),
    key = record.id,
    account = await db.get('account', key)
  check(account, 'Account not found.', 404)
  await db.set('account', key, { ...account, mustChangePassword: true }, record.owner)
  await db.set('credential', key, await encode(temporary), record.owner)
  await revokeSessions(db, record.owner)
  await audit(db, actor, 'Temporary password issued', record.studentId)
  return temporary
}
export async function mfaSetup(db, user, account) {
  check(isAdmin(user), 'Administrator access required.', 403)
  check(!account.mfa?.enrolled, 'Multi-factor authentication is already enrolled.', 409)
  const secret = account.mfa?.secret || generateSecret()
  await db.set('account', hash(user), { ...account, mfa: { secret, enrolled: false } }, user)
  return { secret, uri: authenticatorUri(secret, user) }
}
// Completes enrolment with a code from the authenticator that just read the secret.
export async function mfaConfirm(db, user, session, account, code, verify) {
  check(isAdmin(user), 'Administrator access required.', 403)
  check(account.mfa?.secret && !account.mfa.enrolled, 'Start the authenticator setup first.', 409)
  const step = verify(account.mfa.secret, code)
  check(step >= 0, 'That code does not match. Check the time on your device and try the next code.', 401)
  const codes = recoveryCodes()
  await db.set('account', hash(user), { ...account, mfa: { secret: account.mfa.secret, enrolled: true, usedStep: step, recovery: codes.map(hash) } }, user)
  const row = session && await db.get('session', hash(session))
  if (row?.mfaRequired) await db.set('session', row.id, { ...row, mfaRequired: false }, user)
  await audit(db, user, 'Multi-factor authentication enrolled', 'self')
  return codes
}
