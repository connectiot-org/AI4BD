import { check, write, HTTPError, log } from './db.mjs'
import { roleFor } from './catalog.mjs'
import { active, canTeachCourse } from './learning.mjs'

const env=process.env
// The assistant is optional. All three settings are needed together; a partial
// configuration is reported as misconfigured rather than silently disabled.
const aiSettings=['AI4BD_AI_ENDPOINT','AI4BD_AI_MODEL','AI4BD_AI_KEY'].map(k=>(env[k]||'').trim())
export const assistantEnabled=aiSettings.every(Boolean)&&URL.canParse(aiSettings[0])&&new URL(aiSettings[0]).protocol==='https:'
export function assistantState(){
  if(assistantEnabled)return 'enabled'
  return aiSettings.some(Boolean)?'misconfigured':'disabled'
}
const dailyLimit=Math.min(100000,Math.max(1,Number(env.AI4BD_AI_DAILY_LIMIT)||300))
const validPrompt=(p)=>typeof p==='string'&&p.trim().length>0

// No student records, saved grades, answer keys or submissions are fetched for the model.
export async function assist(d,{user,val,quota,count}){
  check(user,'Sign in to continue.',401)
  check(assistantEnabled,'The optional assistant is disabled.',503)
  check(d.consent==='yes','Confirm the sharing notice.')
  const prompt=val('prompt',600)
  check(validPrompt(prompt),'Write a question first.')
  const context=await write(async db=>{
    let instructions
    if(d.action==='assist.lesson'){
      const e=await db.get('enrol',val('eid'))
      check(active(e)&&e.owner===user,'No lesson access.',403)
      const release=await db.get('release',e.release)
      const lesson=release.lessons.find(l=>l.id===d.lesson)
      check(lesson,'Lesson not found.',404)
      instructions='Give a short explanation using this lesson. Ask a guiding question. Do not solve graded work. If the lesson does not cover the question, say so.\n'+lesson.body
    }else{
      await canTeachCourse(db,val('cid'),user,await roleFor(db,user))
      instructions=d.kind==='question'?'Draft one original quiz question, four options, an answer and explanation for a teacher to review.':'Draft a short lesson with an objective, example, exercise and reflection prompt. Mark unsupported claims for review.'
    }
    // Per-member hourly quota, then a site-wide daily budget so a single cohort
    // cannot run an unbounded provider bill.
    await quota(db,'assistant:'+user,12,3600000)
    await quota(db,'assistant:global:'+new Date().toISOString().slice(0,10),dailyLimit,86400000)
    return instructions
  })
  const started=Date.now()
  let result,status
  try {
    const res=await fetch(env.AI4BD_AI_ENDPOINT,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(16000),
      headers:{'content-type':'application/json',Authorization:'Bearer '+env.AI4BD_AI_KEY},
      body:JSON.stringify({model:env.AI4BD_AI_MODEL,messages:[
        {role:'system',content:'You are an AI4BD learning assistant. Reply in the language of the user. Use plain text. '+context},
        {role:'user',content:prompt}],max_tokens:650})
    })
    status=res.status
    if(res.ok){
      const body=await res.json().catch(()=>null)
      result=body?.choices?.[0]?.message?.content
    }
  }catch(error){
    // Timeouts and network failures are reported, never replaced with fabricated output.
    log('warn','assistant_request',{outcome:'unreachable',error:error.name,ms:Date.now()-started})
    await count?.('assistant_failure')
    throw new HTTPError('Assistant unavailable. Try again later.',503)
  }
  if(typeof result!=='string'||!result.trim()){
    log('warn','assistant_request',{outcome:'provider_error',status,ms:Date.now()-started})
    await count?.('assistant_failure')
    throw new HTTPError('Assistant unavailable. Try again later.',502)
  }
  log('info','assistant_request',{outcome:'ok',status,ms:Date.now()-started})
  await count?.('assistant_reply')
  return {ok:true,message:'AI draft · Check before use.\n\n'+result.slice(0,5500)}
}
