// Administrators must enrol an authenticator app before their session is
// trusted. Test sign-ins for the administrator address complete that step.
import { codeAt, decodeSecret, currentStep } from '../../src/totp.mjs'
export async function enrolMfa(post, sid) {
  const setup = await post({ action: 'lab.mfaSetup' }, sid)
  if (setup.http !== 200) throw new Error('MFA setup failed: ' + setup.text)
  const code = codeAt(decodeSecret(setup.secret), currentStep())
  const done = await post({ action: 'lab.mfaConfirm', code }, sid)
  if (done.http !== 200) throw new Error('MFA confirmation failed: ' + done.text)
  return sid
}
