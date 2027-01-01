// Local preview data for the research lab. Practice mode only: the script
// refuses to run against a hosted deployment or a configured PostgreSQL database.
//
//   npm run admin:provision        # once, creates the administrator
//   npm run lab:demo               # adds sample students and lab records
//
// Every record is clearly sample data for looking at the interface; nothing here
// touches production and no password is stored.
import { database, write, close, practice, cfg, hash } from '../src/db.mjs'
import { provisionStudent } from '../src/lab-auth.mjs'
import { weekEnding, steps } from '../src/lab-data.mjs'

if (!practice) {
  console.error('The lab preview runs only in local practice mode (no DATABASE_URL). Nothing was changed.')
  process.exit(1)
}
if (!cfg.admin) {
  console.error('Set ADMIN_EMAIL and run `npm run admin:provision` first. Nothing was changed.')
  process.exit(1)
}
const { read } = await database()
if (!(await read.get('account', hash(cfg.admin)))) {
  console.error('No administrator account yet. Run `npm run admin:provision` first. Nothing was changed.')
  process.exit(1)
}
const issued = []
const week = weekEnding(Date.now())
await write(async (db) => {
  const existing = await db.list('labStudent')
  if (existing.length) {
    console.log('Sample students already exist (' + existing.length + '). Nothing was changed.')
    return
  }
  const intern = await provisionStudent(db, { email: 'nusrat@example.test', name: 'Nusrat Jahan', studentId: 'AI4BD-2027-001', team: 'NLP', supervisor: 'Dr. Rahman', duration: '6 months' }, cfg.admin)
  const second = await provisionStudent(db, { email: 'tanvir@example.test', name: 'Tanvir Hasan', studentId: 'AI4BD-2027-002', team: 'Computer Vision', supervisor: 'Dr. Karim', duration: '12 months' }, cfg.admin)
  issued.push(intern, second)
  for (const [index, s] of [intern, second].entries()) {
    await db.set('labProfile', hash(s.address), { name: s.name, institution: 'Sample University', interests: 'Sample research interests', biography: 'Sample biography for the local preview.', github: 'https://github.com/example', linkedin: '' }, s.address)
    await db.set('labSkill', hash(s.address + '|Python'), { skill: 'Python', level: 'Working', note: 'Sample note' }, s.address)
    await db.set('labTask', 'TASK-DEMO-' + (index + 1), { id: 'TASK-DEMO-' + (index + 1), title: 'Reproduce the published baseline', description: 'Sample task description.', priority: 'High', status: 'In Progress', progress: 40, deadline: week, start: week, deliverables: 'Notebook', repo: '', feedback: '', history: [], createdAt: Date.now(), updatedAt: Date.now() }, s.address)
    await db.set('labReport', hash(s.address + '|' + week), { id: hash(s.address + '|' + week), week, status: 'Draft', activities: 'Sample draft', history: [], updatedAt: Date.now() }, s.address)
  }
  await db.set('labProject', 'PRJ-DEMO1', { id: 'PRJ-DEMO1', title: 'Sample research project', problem: 'Sample problem statement.', objectives: 'Sample objectives.', description: '', methodology: '', deliverables: '', supervisor: 'Dr. Rahman', start: '', deadline: '', repo: '', status: 'Planned', createdAt: Date.now(), createdBy: cfg.admin, updatedAt: Date.now(), members: [intern.address], milestones: steps.map(([key]) => ({ key, status: 'Not started', evidence: '', notes: '', limitations: '', updated: 0 })) }, '')
  await db.set('labMember', hash('PRJ-DEMO1|' + intern.address), { project: 'PRJ-DEMO1' }, intern.address)
  await db.set('labAnnouncement', 'ANN-DEMO1', { id: 'ANN-DEMO1', title: 'Sample announcement', body: 'Sample text for the local preview.', category: 'General', audience: '', published: true, pinned: true, createdAt: Date.now() }, cfg.admin)
  await db.set('labMeeting', 'MTG-DEMO1', { id: 'MTG-DEMO1', title: 'Sample reading group', startsAt: Date.now() + 3 * 86400000, duration: 60, location: '', agenda: 'Sample agenda', audience: '', createdAt: Date.now() }, cfg.admin)
})
if (issued.length) {
  console.log('Sample students created. Temporary passwords (shown once, not stored):')
  for (const s of issued) console.log('  ' + s.address + '  ' + s.password + '  (student id ' + s.studentId + ')')
  console.log('Sign in at /login and change the temporary password when prompted.')
}
await close()
