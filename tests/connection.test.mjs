import test from 'node:test'
import assert from 'node:assert/strict'
import {validConnection} from '../scripts/connect-neon.mjs'
import {target} from '../scripts/connect-neon.mjs'
import {checkSite, parseArgs, retiredOrigins} from '../scripts/live-check.mjs'

test('Setup accepts a matched Neon database path and rejects invalid configuration',()=>{
  const pg='postgresql://example:fake@ep-sample-pooler.eu-west-2.aws.neon.tech/neondb?sslmode=require'
  const auth='https://ep-sample.neonauth.eu-west-2.aws.neon.tech/neondb/auth'
  assert.equal(validConnection(pg,auth),true)
  for (const other of ['bad',auth.replace('https:','http:'),auth+'?foo=bar',auth.replace('/neondb','/another'),auth.replace('neon.tech','example.test')])
    assert.equal(validConnection(pg,other),false)
  assert.equal(validConnection(pg.replace(':fake',''),auth),false)
})
test('Setup derives its target from arguments, the environment or a linked project, never a constant',()=>{
  const linked={file:'/nonexistent/.vercel/project.json'}
  assert.deepEqual(target({args:['--scope','team-a','--url','https://site.example/'],env:{},...linked}),
    {project:'',team:'',scope:'team-a',url:'https://site.example/'})
  assert.equal(target({args:[],env:{VERCEL_PROJECT_ID:'prj_1',VERCEL_ORG_ID:'team_1',VERCEL_SCOPE:'team-b',AI4BD_SITE_URL:'https://env.example'},...linked}).url,'https://env.example')
  assert.equal(target({args:['--scope','team-a'],env:{},file:process.cwd()+'/tests/fixtures/linked-project.json'}).project,'prj_linked')
})
// A fake deployment: `ready` controls readiness, `release` the reported commit.
const fake=(ready,release='c11d9c7')=>{
  const page=(body)=>new Response(body)
  const form='<form data-action="password"><input type="password">'
  return async url=>url.endsWith('health/live')
    ? ready?Response.json({ok:true,release}):page('')
    : url.endsWith('health/ready')
    ? Response.json(ready?{ok:true,storage:'connected',authentication:'configured',passwordRecovery:'configured',release}
      :{ok:false,storage:'missing',authentication:'unavailable',passwordRecovery:'unavailable',release,missing:['DATABASE_URL']},{status:ready?200:503})
    : url.endsWith('robots.txt')?page('User-agent: *\nDisallow: /\n')
    : url.endsWith('/forgot-password')?page('<form data-action="code"></form><form data-action="verify"></form>')
    : url.endsWith('/signup')?page('<form data-action="register"><input type="password">'+
      ['student','instructor','business','admin'].map((k)=>`<input type="radio" name="workspace" value="${k}" required>`).join(''))
    : /\/(login|student|teaching|business|admin)$/.test(url)?page(form)
    : page('<html>AI4BD</html>')
}
test('Deployment checker requires a connected database, recovery and a matching release',async()=>{
  const ok=await checkSite(fake(true),{url:'https://ai4bd-gamma.vercel.app/',sha:'c11d9c75b1b70fc88f813e0d957dd55c4639f0fc',forms:true})
  assert.equal(ok.verdict,'ready'); assert.equal(ok.ok,true); assert.equal(ok.origin,'https://ai4bd-gamma.vercel.app')
  assert.equal(ok.checks.identity,true); assert.equal(ok.checks.forms,true)
  const notReady=await checkSite(fake(false),{url:'https://ai4bd-gamma.vercel.app',sha:'c11d9c7'})
  assert.equal(notReady.verdict,'not-ready'); assert.equal(notReady.ok,false)
  assert.match(notReady.problems.join(' '),/missing/)
})
test('Deployment checker rejects a different release and a retired origin',async()=>{
  const other=await checkSite(fake(true,'deadbee'),{url:'https://ai4bd-gamma.vercel.app',sha:'c11d9c7'})
  assert.equal(other.verdict,'wrong-deployment'); assert.equal(other.checks.identity,false)
  assert.match(other.problems.join(' '),/deadbee/)
  for (const origin of retiredOrigins) {
    const retired=await checkSite(fake(true),{url:origin,sha:'c11d9c7'})
    assert.equal(retired.verdict,'wrong-deployment'); assert.equal(retired.ok,false)
    assert.equal((await checkSite(fake(true,'c11d9c7'),{url:origin,sha:'c11d9c7',allowRetired:true})).verdict,'ready')
  }
  const unreachable=await checkSite(async()=>{throw new TypeError('fetch failed')},{url:'https://ai4bd-gamma.vercel.app'})
  assert.equal(unreachable.verdict,'error')
  // A preview behind Vercel Authentication answers with a login redirect: reported precisely, never as ready.
  const protectedSite=async()=>new Response(null,{status:302,headers:{location:'https://vercel.com/sso-api?url=https%3A%2F%2Fai4bd.vercel.app%2F&nonce=abc'}})
  const guarded=await checkSite(protectedSite,{url:'https://ai4bd-git-main-team.vercel.app',sha:'c11d9c7'})
  assert.equal(guarded.verdict,'error')
  assert.match(guarded.problems[0],/Vercel Authentication/)
  const redirected=await checkSite(async()=>new Response(null,{status:301,headers:{location:'https://elsewhere.example/?x=1'}}),{url:'https://ai4bd-gamma.vercel.app'})
  assert.equal(redirected.verdict,'error')
  assert.match(redirected.problems[0],/redirected to https:\/\/elsewhere\.example\//)
  // An unrelated site that answers with HTML everywhere fails cleanly instead of crashing.
  const unrelatedSite=async()=>new Response('<html>other</html>')
  const unrelated=await checkSite(unrelatedSite,{url:'https://ai4bd-gamma.vercel.app',sha:''})
  assert.equal(unrelated.verdict,'not-ready'); assert.equal(unrelated.checks.live,false)
  // With an expected commit, a site that reports no release is treated as the wrong deployment.
  assert.equal((await checkSite(unrelatedSite,{url:'https://ai4bd-gamma.vercel.app',sha:'c11d9c7'})).verdict,'wrong-deployment')
})
test('Deployment checker arguments are explicit and validated',()=>{
  assert.deepEqual(parseArgs(['--url','https://ai4bd-gamma.vercel.app/','--forms']),
    {url:'https://ai4bd-gamma.vercel.app',sha:'',forms:true,allowRetired:false,error:''})
  for (const args of [[],['--url','http://insecure.example'],['--url','https://site.example/path'],
    ['--url','https://user:pass@site.example'],['--url','https://site.example?x=1'],['--url','https://site.example','--sha','nope'],['--wat']])
    assert.ok(parseArgs(args).error,args.join(' '))
})
