import {active,ready,progress,notice} from './learning.mjs'
import {hash,notify} from './db.mjs'
import {kinds,labSettings,weekEnding,dueMs} from './lab-data.mjs'

// Run inside a write transaction. Record the event once, even if delivery needs a retry.
export async function reminders(db,now=Date.now()){
  return (await courseReminders(db,now))+(await labReminders(db,now))
}
// Research lab: weekly reports overdue after their deadline (checked once a day
// after the deadline) and tasks due within 48 hours. One notice per report or task.
async function labReminders(db,now){
  const settings=await labSettings(db)
  const week=weekEnding(now-7*86400000,settings.reportDay),due=dueMs(week,settings.reportTime)
  let count=0
  if(due<=now&&now-due<86400000)
    for(const student of await db.list(kinds.student)){
      if(student.status!=='Active')continue
      const key=hash(student.owner+'|'+week+'|overdue')
      const report=await db.get(kinds.report,hash(student.owner+'|'+week))
      if(await db.get(kinds.reminder,key)||report&&['Submitted','Approved'].includes(report.status))continue
      await db.set(kinds.reminder,key,{kind:'report',week},student.owner)
      await notify(db,student.owner,'AI4BD Research Lab · Weekly report overdue','Your weekly report for the week ending '+week+' is overdue. Submit it from Weekly Reports.','')
      if(++count===50)break
    }
  for(const task of await db.list(kinds.task)){
    if(task.status==='Completed'||!task.deadline)continue
    const at=Date.parse(task.deadline)
    if(!(at>now&&at-now<=48*3600000))continue
    const key=hash(task.id+'|'+task.deadline)
    if(await db.get(kinds.reminder,key))continue
    await db.set(kinds.reminder,key,{kind:'task'},task.owner)
    await notify(db,task.owner,'AI4BD Research Lab · Task due soon','"'+task.title+'" is due '+task.deadline+'.','')
    if(++count===50)break
  }
  return count
}
async function courseReminders(db,now){
  const courses=(await db.list('course')).filter(c=>c.due && Date.parse(c.due)>now && Date.parse(c.due)-now<=48*3600000)
  if(!courses.length)return 0
  const byId=new Map(courses.map(c=>[c.id,c]))
  let count=0
  for(const entry of await db.list('enrol')){
    const course=byId.get(entry.cid)
    if(!course||!active(entry))continue
    const key=hash(entry.id+'|'+course.due)
    if(await db.get('reminder',key)||ready(await progress(db,entry)))continue
    const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'}).format(new Date(course.due))
    const mail=await notice(db,entry.owner,'Course target approaching','Your course target is '+date+' Dhaka time. Sign in to check the remaining work.','/student/'+entry.id)
    await db.set('reminder',key,{mail},entry.id)
    if(++count===25)break
  }
  return count
}
