import {returnPath,withReturn} from './return-path.mjs'
import {isWorkspace, registrationDestination, workspaceForPath} from './workspaces.mjs'
import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { cfg, canSign, canRecover, canMail, check, hash, token, otp, write, deliver, practice, neonLogin, database, live, HTTPError } from './db.mjs'
import { sendNeonCode, verifyNeonCode } from './neon-login.mjs'
import { studentRecord } from './lab-data.mjs'
import { matchingStep } from './totp.mjs'

export const occupations = ['Student','Professional','Researcher','Educator','Other']
export function registrationWorkspace(data) {
  check(isWorkspace(data.workspace), 'Choose a workspace to create your account.')
  return data.workspace
}
export const interests = ['AI & Machine Learning','AI Product','AI for Everyone / Marketing','Research & development','Career development','Other']
export function memberDetails(data,signup=false) {
  const required = (key, limit) => {
    const value = typeof data[key] === 'string' ? data[key].trim() : ''
    check(value.length > 0 && value.length <= limit, 'Check the '+key+' field.')
    return value
  }
  const name = required('name',110), country = required('country',80)
  const phone = required('phone',32).replace(/[ ()-]/g,'')
  check(/^\+[1-9]\d{7,14}$/.test(phone),'Include the country code, e.g. +8801712345678.')
  if(signup)return {name,phone,country}
  const occupation = required('occupation',40), interest = required('interest',80)
  check(occupations.includes(occupation) && interests.includes(interest),'Select a listed status and interest.')
  const institution = String(data.institution || '').trim()
  check(institution.length <= 180 && (occupation!=='Student'||institution),'Please enter your institution.')
  return {name, phone, country, occupation, institution, interest}
}

const derive = promisify(scrypt)
const digest = (secret,salt) => derive(secret,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
const wrong='Incorrect email, username or password. If you previously signed in by code, use Forgot password.'
const invalid='Recovery code incorrect or expired. Request another code if needed.'
const reserved='This email is unavailable. Sign in or choose Forgot password to set a password.'
const normal=value=>String(value??'').trim().toLowerCase()
const usernamePattern=/^[a-z0-9][a-z0-9._-]{2,29}$/
function validatePassword(value,confirm){
  check(typeof value==='string'&&value.trim().length>=15&&value.length<=256,'Use 15 to 256 characters for your password.')
  check(value===confirm,'Passwords do not match.')
}
export async function encode(password){
  const salt=token(16)
  return {salt,digest:(await digest(password,salt)).toString('hex'),version:token(16)}
}
async function matches(value,cred){
  check(typeof value==='string'&&value.length>0&&value.length<=256,wrong,401)
  const actual=await digest(value,cred?.salt||token(16))
  check(cred?.digest?.length===128&&timingSafeEqual(actual,Buffer.from(cred.digest,'hex')),wrong,401)
}
async function usernameFor(db,name,email){
  const username=normal(name)
  if(!username)return ''
  check(usernamePattern.test(username),'Use 3–30 letters (a–z), digits, dots, underscores or hyphens. Start with a letter or digit.')
  const old=await db.get('username',username)
  check(!old||old.owner===email,'That username is taken.',409)
  await db.set('username',username,{},email)
  return username
}
export async function updateUsername(db,user,value){
  const key=hash(user),account=await db.get('account',key)
  check(account,'Account unavailable.',401)
  const username=await usernameFor(db,value,user)
  check(username,'Enter a username.')
  if(account.username&&account.username!==username)await db.del('username',account.username)
  await db.set('account',key,{...account,username},user)
  return {ok:true,path:'/account/profile?username=1'}
}
export async function requiresClaim(db,email){
  return email===cfg.admin||await db.assignedAddress(email)
}
// Identity policy. On hosted deployments, actions that bind AI4BD to a person
// (an application, an enrolment, an accepted invitation) require an email that
// has been verified with a single-use code. Local practice has no mail route and
// is exempt. Staff addresses are additionally protected by requiresClaim().
export async function requireVerified(db,email){
  if(!live)return
  const account=await db.get('account',hash(email))
  check(account?.verifiedAt,'Verify your email address before you continue. Open Account → Security to send a verification code.',403)
}
export async function issue(db,email,session,account,next,flags={}){
  const now=Date.now(),sid=token(32)
  await db.set('account',hash(email),{...account,lastLogin:now},email)
  if(session)await db.del('session',hash(session))
  await db.set('session',hash(sid),{expires:now+604800000,method:'password',unverified:!account.verifiedAt,...flags},email)
  return {ok:true,path:returnPath(next),cookie:sid}
}
async function rotate(db,email,credential,verified,next){
  const key=hash(email),account=await db.get('account',key)
  if(verified){
    await db.set('account',key,{...account,verifiedAt:Date.now()},email)
    await db.inferSignup(key)
  }
  const {mustChangePassword:done,...current}=await db.get('account',key)||{}
  if(done)await db.set('account',key,current,email)
  await db.set('credential',key,credential,email)
  for(const row of await db.list('session',email))await db.del('session',row.id)
  for(const row of await db.list('otp',email))await db.del('otp',row.id)
  await db.log(email,'Password changed and sessions revoked','self')
  return {ok:true,cookie:'',path:withReturn('/login?updated=1',returnPath(next)),reauth:true}
}
export async function authenticate(d,{user,session,ip},quota,mail){
  check(canSign,'Account services unavailable.',503)
  const {read}=await database()
  if(d.action==='register'){
    // Invitation-only policy: no public self-registration. The check is repeated
    // inside the transaction that would create the records, so it cannot be
    // bypassed by a direct request, and no account row is ever written.
    check(practice,'Accounts are created by the administrator for invited candidates only.',403)
    const workspace=registrationWorkspace(d)
    const email=mail(d.email),key=hash(email)
    const {name,...contact}=memberDetails(d,true)
    validatePassword(d.password,d.confirmPassword)
    await write(async db=>{
      await db.cleanup()
      await quota(db,'registration:'+ip,20,900000)
    })
    const credential=await encode(d.password)
    return write(async db=>{
      check(practice,'Accounts are created by the administrator for invited candidates only.',403)
      check(!await db.get('account',key)&&!await db.get('credential',key)&&
        !await requiresClaim(db,email)&&!await db.hasMemberHistory(email),reserved,409)
      const username=await usernameFor(db,d.username,email)
      await db.set('profile',key,{name,bio:'',url:'',share:false},email)
      await db.set('contact',key,contact,email)
      await db.set('credential',key,credential,email)
      const next=registrationDestination(workspace,returnPath(d.next))
      const result=await issue(db,email,session,{createdAt:Date.now(),username},next)
      await db.recordSignup(key,workspace)
      return result
    })
  }
  if(d.action==='password'||d.action==='changePassword'){
    const change=d.action==='changePassword'
    if(change)check(user&&session,'Sign in first.',401)
    const identifier=change?user:normal(d.identifier??d.email)
    check(identifier&&identifier.length<=254,wrong,401)
    const email=identifier.includes('@')?identifier:
      (usernamePattern.test(identifier)?(await read.get('username',identifier))?.owner:null)
    const key=hash(email||identifier)
    const cred=await write(async db=>{
      await db.cleanup()
      await quota(db,'pw-ip:'+ip,60,900000)
      await quota(db,'pw:'+key,10,900000)
      return db.get('credential',key)
    })
    if(!change||cred)await matches(d.password,cred)
    if(change){
      validatePassword(d.newPassword,d.confirmPassword)
      check(d.newPassword!==d.password,'Choose a password that is different from the current one.')
    }
    const fresh=change?await encode(d.newPassword):null
    return write(async db=>{
      const account=await db.get('account',key),current=await db.get('credential',key)
      check(email&&account&&current?.version===cred?.version,wrong,401)
      if(!identifier.includes('@'))check(account.username===identifier,wrong,401)
      if(!account.verifiedAt)check(!await requiresClaim(db,email),'Use Forgot password to claim your assigned account.',403)
      if(!change){
        // Roles are decided here, on the server, from the stored records only.
        const student=await studentRecord(db,email)
        if(student&&student.status!=='Active')throw new HTTPError('This account is '+student.status.toLowerCase()+'. Contact the administrator.',403)
        let next=returnPath(d.next)
        if(email===cfg.admin){
          if(account.mfa?.enrolled){
            // The password is correct; a second factor is still required before any session is trusted.
            if(session)await db.del('session',hash(session))
            const pending=token(32),now=Date.now()
            await db.set('account',key,{...account,lastLogin:now},email)
            // The five-minute pending session is sent as the cookie; it can do nothing except complete this step.
            await db.set('session',hash(pending),{expires:now+300000,method:'password',mfaPending:true},email)
            return {ok:true,mfa:true,path:'/login?mfa=1',cookie:pending}
          }
          next=/^\/admin(?:[/?#]|$)/.test(next)?next:'/admin'
          return issue(db,email,session,account,next,{mustChange:!!account.mustChangePassword,mfaRequired:!account.mfa?.enrolled})
        }
        if(student)next=/^\/(?:lab|dashboard|student|notifications|account|files)(?:[/?#]|$)/.test(next)?next:'/dashboard'
        else if(workspaceForPath(next)==='admin'){
          // Members without staff access land on their dashboard instead of a refused staff page.
          const role=(await db.get('role',email))?.role||'student'
          if(['student','instructor'].includes(role))next='/dashboard'
        }
        return issue(db,email,session,account,next,student?{mustChange:!!account.mustChangePassword}:{})
      }
      const active=await db.get('session',hash(session))
      check(active?.owner===email&&active.expires>Date.now()&&(cred||account.verifiedAt),'Sign in again.',401)
      return rotate(db,email,fresh,false,'/dashboard')
    })
  }
  if(d.action==='mfa'){
    // Second step of an administrator sign-in: a six-digit authenticator code
    // from the current or adjacent 30-second step, or a one-time recovery code.
    const code=String(d.code||'').trim()
    // The address comes from the pending session on the server, never from the request.
    const email=user
    check(email&&session&&email===cfg.admin,'Start by signing in with your password.',401)
    const key=hash(email),account=await read.get('account',key)
    const pending=await read.get('session',hash(session))
    check(pending?.mfaPending&&pending.expires>Date.now()&&account?.mfa?.enrolled,'Start by signing in with your password.',401)
    await write(async db=>{
      await db.cleanup()
      await quota(db,'mfa:'+key,10,300000)
    })
    return write(async db=>{
      const current=await db.get('account',key),row=await db.get('session',hash(session))
      check(row?.mfaPending&&row.expires>Date.now()&&current?.mfa?.enrolled,'Start by signing in with your password.',401)
      const step=matchingStep(current.mfa.secret,code),normal=code.toUpperCase()
      const recovery=step<0?(current.mfa.recovery||[]).indexOf(hash(normal)):-1
      const fresh=step>(current.mfa.usedStep??-1)
      check(fresh||recovery>=0,'Incorrect code. Use the next code from your authenticator app or a recovery code.',401)
      const mfa={...current.mfa}
      if(recovery>=0){mfa.recovery=mfa.recovery.filter((_,i)=>i!==recovery);mfa.recoveryUsed=(mfa.recoveryUsed||0)+1}
      else mfa.usedStep=step
      await db.set('account',key,{...current,mfa},email)
      await db.log(email,'Signed in with a second factor','self')
      return issue(db,email,session,{...current,mfa},'/admin',{mfa:true,mustChange:!!current.mustChangePassword})
    })
  }
  // Codes serve exactly two purposes: recovering a password and verifying the
  // signed-in member's own email. Legacy login challenges remain invalid.
  const verifying=d.intent==='verification'
  check(d.action==='verify'||(d.action==='code'&&(d.intent==='recovery'||verifying)),'Sign in with your password. Codes are only for password recovery.')
  check(canRecover,verifying?'Email verification is unavailable.':'Recovery email is unavailable.',503)
  if(verifying)check(user,'Sign in to continue.',401)
  const email=verifying?user:mail(d.email),key=hash(email)
  if(verifying&&d.action==='code'){
    const account=await read.get('account',key)
    if(account?.verifiedAt)return {ok:true,verified:true}
    const code=otp(),id=token(18),expires=Date.now()+(neonLogin?300000:600000)
    await write(async db=>{
      await db.cleanup()
      await quota(db,'send:'+ip,40,600000)
      await quota(db,'otp:'+email,5,600000)
      for(const old of await db.list('otp',email))await db.del('otp',old.id)
      await db.set('otp',id,{purpose:'verify-email',tries:0,expires,
        ...(neonLogin?{provider:'neon'}:{digest:hash(id+code)})},email)
    })
    try{
      if(neonLogin)await sendNeonCode(email)
      else await deliver(email,'Verify your AI4BD email address','Your verification code is '+code+'. It expires in 10 minutes. Never share it. Ignore this email if you did not request it.',id)
    }catch(error){
      await write(db=>db.del('otp',id))
      throw error
    }
    return {ok:true,challenge:id,lifetime:Math.max(0,expires-Date.now()),...(practice&&!canMail?{devCode:code}:{})}
  }
  if(verifying){
    // Confirm the signed-in member's email with a single-use code. No password is involved.
    const id=String(d.challenge||''),code=String(d.code||'').trim()
    check(/^[a-f0-9]{36}$/.test(id)&&/^\d{6,8}$/.test(code),invalid,401)
    const valid=r=>r?.owner===user&&r.purpose==='verify-email'&&r.expires>Date.now()
    const pending=await read.get('otp',id)
    check(valid(pending)&&pending.tries<5,invalid,401)
    if(neonLogin)await verifyNeonCode(id,user,code)
    const grant=await write(async db=>{
      const r=await db.get('otp',id)
      if(!valid(r)||(neonLogin?r.provider!=='neon':r.provider||r.tries>=5))return false
      if(!neonLogin&&hash(id+code)!==r.digest){
        await db.set('otp',id,{...r,tries:r.tries+1})
        return false
      }
      await db.del('otp',id)
      return true
    })
    check(grant,invalid,401)
    return write(async db=>{
      const account=await db.get('account',key)
      check(account,'Account unavailable.',401)
      if(!account.verifiedAt)await db.set('account',key,{...account,verifiedAt:Date.now()},user)
      if(session){const row=await db.get('session',hash(session));if(row?.owner===user)await db.set('session',row.id,{...row,unverified:false},user)}
      await db.log(user,'Email address verified','self')
      return {ok:true,verified:true,path:returnPath(d.next||'/account/security?verified=1')}
    })
  }
  if(d.action==='code'){
    const code=otp(),id=token(18),expires=Date.now()+(neonLogin?300000:600000)
    const eligible=await write(async db=>{
      await db.cleanup()
      await quota(db,'send:'+ip,40,600000)
      await quota(db,'otp:'+email,5,600000)
      if(!await db.get('account',key)&&!await requiresClaim(db,email)&&!await db.hasMemberHistory(email))return false
      const intern=await db.get('labStudent',key)
      if(intern&&intern.status!=='Active')throw new HTTPError('This account is '+intern.status.toLowerCase()+'. Contact the administrator.',403)
      const credential=await db.get('credential',key)
      for(const old of await db.list('otp',email))await db.del('otp',old.id)
      await db.set('otp',id,{purpose:'recover-password',version:credential?.version||null,tries:0,expires,
        ...(neonLogin?{provider:'neon'}:{digest:hash(id+code)})},email)
      return true
    })
    if(eligible)try{
      if(neonLogin)await sendNeonCode(email)
      else await deliver(email,'Reset your AI4BD password','Your password reset code is '+code+'. It expires in 10 minutes. Never share it. Ignore this email if you did not request it.',id)
    }catch(error){
      await write(db=>db.del('otp',id))
      throw error
    }
    return {ok:true,challenge:id,lifetime:Math.max(0,expires-Date.now()),...(eligible&&practice&&!canMail?{devCode:code}:{})}
  }
  const id=String(d.challenge||''),code=String(d.code||'').trim()
  check(/^[a-f0-9]{36}$/.test(id)&&/^\d{6,8}$/.test(code),invalid,401)
  const valid=r=>r?.owner===email&&r.purpose==='recover-password'&&r.expires>Date.now()
  const pending=await read.get('otp',id)
  check(valid(pending)&&pending.tries<5,invalid,401)
  validatePassword(d.newPassword,d.confirmPassword)
  if(neonLogin)await verifyNeonCode(id,email,code)
  const grant=await write(async db=>{
    const r=await db.get('otp',id)
    if(!valid(r)||(neonLogin?r.provider!=='neon':r.provider||r.tries>=5))return false
    if(!neonLogin&&hash(id+code)!==r.digest){
      await db.set('otp',id,{...r,tries:r.tries+1})
      return false
    }
    await db.del('otp',id)
    return true
  })
  check(grant,invalid,401)
  const credential=await encode(d.newPassword)
  return write(async db=>{
    const current=await db.get('credential',key)
    check((current?.version||null)===pending.version,invalid,401)
    return rotate(db,email,credential,true,d.next)
  })
}
