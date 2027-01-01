import { esc, icon, link, button, form, field, select, tick, hidden, when, day } from './ui.mjs'
import { cfg, hash, check } from './db.mjs'
import {
  kinds, steps, skills, priorities, taskStatuses, reportStatuses, submissionStatuses, projectStatuses, announcementCategories, documentCategories,
  weekdays, labSettings, paginate, pager, pageSize, isAdmin, studentKey, dueMs,
} from './lab-data.mjs'
import { labPage, head, stats, badge, emptyState, table, card, grid, avatar, area, para, list } from './lab-ui.mjs'
import { storageMode } from './storage.mjs'

// Administrator dashboard. Every page is rendered only for the administrator
// (checked by the caller), and every form targets a lab.* action that repeats
// the authorisation check on the server.
const K = kinds
const safe = (href, label) => link(href, label)
const ext = (url, label = 'Open') => (url ? `<a class="arrowlink" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('arrow-up-right', 16)}</a>` : '—')
const tabs = ['overview', 'students', 'projects', 'tasks', 'weekly-reports', 'submissions', 'lab-content', 'announcements', 'meetings', 'teams', 'documents', 'audit', 'settings']
const idField = (id) => hidden('id', id)
const adminField = (value = '') => `<input type="hidden" name="student" value="${esc(value)}">`

async function overview(c) {
  const db = c.db, now = Date.now(), settings = await labSettings(db)
  const [students, projects, tasks, reports, submissions, auditRows] = await Promise.all([db.list(K.student), db.list(K.project), db.list(K.task), db.list(K.report), db.list(K.submission), db.page(K.audit, undefined, 0, 8)])
  const active = students.filter((s) => s.status === 'Active')
  const week = reports.filter((r) => r.status === 'Submitted').length
  const body = head('Administration', 'AI4BD Research Lab · ' + students.length + ' student account(s) · mission: building 100,000 AI talents in 15 years.', safe('/admin?tab=students', 'Manage students')) +
    stats([
      ['Total students', students.length, '/admin?tab=students'], ['Active interns', active.length, '/admin?tab=students'], ['Suspended accounts', students.filter((s) => s.status === 'Suspended').length, '/admin?tab=students'],
      ['Projects', projects.length, '/admin?tab=projects'], ['Completed projects', projects.filter((p) => p.status === 'Completed').length, '/admin?tab=projects'],
    ]) +
    stats([
      ['Assigned tasks', tasks.length, '/admin?tab=tasks'], ['Overdue tasks', tasks.filter((t) => t.status !== 'Completed' && t.deadline && Date.parse(t.deadline) < now).length, '/admin?tab=tasks'],
      ['Reports awaiting review', week, '/admin?tab=weekly-reports'], ['Submissions awaiting review', submissions.filter((s) => ['Pending', 'Under review'].includes(s.status)).length, '/admin?tab=submissions'],
      ['Archived accounts', students.filter((s) => s.status === 'Archived').length, '/admin?tab=students'],
    ]) +
    grid(card('Weekly report deadline', `<p>${esc(weekdays[settings.reportDay])} at ${esc(settings.reportTime)} Dhaka time. <a href="/admin?tab=settings">Change</a></p>`),
      card('Recent administrative actions', table(['When', 'Action', 'Target'], auditRows.map((a) => [when(a.at), esc(a.event), esc(a.target || '—')]), 'Recent administrative actions', emptyState('No administrative actions yet', 'Every administrative operation is recorded here.'))), 'two')
  return labPage('Administration', body)
}

async function students(c) {
  const db = c.db, q = (c.params.get('q') || '').trim().toLowerCase(), page = paginate(await db.total(K.student), c.params)
  let rows = await db.page(K.student, undefined, page.offset, pageSize)
  if (q) {
    // Search runs over the stored student list; the result set stays bounded by the page size.
    const all = await db.list(K.student)
    rows = all.filter((s) => [s.name, s.email, s.studentId, s.team, s.supervisor].some((v) => String(v || '').toLowerCase().includes(q))).slice(page.offset, page.offset + pageSize)
  }
  const teams = await db.list(K.team)
  const add = `<details><summary>Add a student</summary>${form('lab.student', field('name', 'Full name', '') + field('email', 'Assigned email', '', 'email') + field('studentId', 'Student ID', '', 'text', true, 'maxlength="25" placeholder="AI4BD-2027-001"') +
    select('team', 'Research team', [['', 'Not assigned'], ...teams.map((t) => [t.name, t.name])], '', false) + field('supervisor', 'Assigned supervisor', '', 'text', false, 'maxlength="110"') + field('duration', 'Internship duration', '', 'text', false, 'maxlength="60" placeholder="6 months"') + field('joined', 'Joining date', '', 'date'), 'Create account')}</details>`
  const importForm = `<details><summary>Import approved students from CSV</summary><p class="hint-line">Columns: email, name, studentId, team, supervisor, duration (optional). At most 60 rows. Temporary passwords are shown once after the import.</p>
    <label>CSV file<input type="file" name="csvfile" accept=".csv,text/csv" data-csv></label>${form('lab.import', field('csv', 'CSV content', '', 'area', true, 'maxlength="120000" data-csv-target'), 'Import and create accounts')}</details>`
  const body = head('Students', 'Provision accounts for selected candidates. Each receives a unique temporary password that must be changed at the first sign-in.', '') +
    card('Provision', `<div class="lab-two">${add}${importForm}</div>`) +
    `<form class="lab-search" method="get" action="/admin" role="search">${hidden('tab', 'students')}<label>Search <input type="search" name="q" value="${esc(q)}" placeholder="Name, email, Student ID, team or supervisor"></label><button class="btn outline" type="submit">Search</button>${q ? safe('/admin?tab=students', 'Clear') : ''}</form>` +
    card(q ? 'Search results' : 'All students', table(['Student ID', 'Name', 'Email', 'Team', 'Supervisor', 'Status', ''], rows.map((s) => [esc(s.studentId), safe('/admin?tab=students&email=' + encodeURIComponent(s.email), s.name), esc(s.email), esc(s.team || '—'), esc(s.supervisor || '—'), badge(s.status), safe('/admin?tab=students&email=' + encodeURIComponent(s.email), 'Manage')]), 'Students', emptyState('No students yet', 'Provision the first student account above.', '', 'users')) + pager(page, '/admin?tab=students' + (q ? '&q=' + encodeURIComponent(q) : '')))
  const address = c.params.get('email')
  if (!address) return labPage('Students', body)
  const record = await db.get(K.student, studentKey(address))
  check(record, 'Student not found.', 404)
  const profile = await db.get(K.profile, record.id), skillRows = await db.list(K.skill, record.owner), docs = await db.list(K.document, record.owner)
  const [tasks, reports, submissions] = await Promise.all([db.list(K.task, record.owner), db.list(K.report, record.owner, 6), db.list(K.submission, record.owner, 6)])
  const status = (value) => (value === record.status ? '' : form('lab.studentStatus', hidden('email', record.email) + hidden('status', value), value === 'Active' ? 'Reactivate' : value, 'mini confirm'))
  const detail = head(record.name, esc(record.studentId) + ' · ' + esc(record.email), safe('/admin?tab=students', 'All students'), badge(record.status)) +
    grid(card('Student record (administrator-controlled)', form('lab.studentUpdate', hidden('email', record.email) + field('name', 'Full name', record.name) + field('studentId', 'Student ID', record.studentId, 'text', true, 'maxlength="25"') + select('team', 'Research team', [['', 'Not assigned'], ...teams.map((t) => [t.name, t.name])], record.team || '') +
      field('supervisor', 'Assigned supervisor', record.supervisor || '', 'text', false, 'maxlength="110"') + field('duration', 'Internship duration', record.duration || '', 'text', false, 'maxlength="60"') + field('joined', 'Joining date', record.joined || '', 'date'), 'Save record')),
      card('Account', `<dl class="lab-dl"><dt>Role</dt><dd>${esc(record.role)}</dd><dt>Profile</dt><dd>${profile?.photo ? 'Photo set · ' : ''}${esc(profile?.institution || 'Institution not added')}</dd><dt>Documents</dt><dd>${docs.length}</dd></dl>
        <div class="lab-actions">${status('Active')}${status('Suspended')}${status('Archived')}</div>
        ${form('lab.passwordReset', hidden('email', record.email), 'Issue a new temporary password', 'mini confirm')}
        <p class="hint-line">Existing passwords cannot be retrieved. Suspending an account ends its active sessions immediately.</p>`, 'two') +
    card('Skills', table(['Skill', 'Level', 'Note', 'Verified', ''], skills.map((s) => { const r = skillRows.find((k) => k.skill === s); return [esc(s), r ? esc(r.level) : '—', r ? esc(r.note || '') : '', r?.verified ? badge('Verified') + ' <small>' + esc(when(r.verifiedAt)) + '</small>' : '—', r ? form('lab.skillVerify', hidden('email', record.email) + hidden('skill', s) + hidden('verified', r.verified ? 'no' : 'yes'), r.verified ? 'Remove verification' : 'Mark verified', 'mini') : ''] }), 'Skills')) +
    card('Internship documents', (storageMode === 'unavailable' ? '<p class="hint-line">File storage is not configured.</p>' : `<form class="lab-upload-form" data-upload-form="document" data-student="${esc(record.email)}">${field('title', 'Title', '', 'text', true, 'maxlength="160"')}${select('category', 'Category', documentCategories, 'Internship document')}<label>File (PDF, JPEG, PNG or WebP, up to 4 MB)<input class="lab-upload" type="file" name="file" accept=".pdf,image/jpeg,image/png,image/webp" required></label><button type="submit" class="btn">${icon('plus', 17)}Upload</button><div class="status" role="status" aria-live="polite"></div></form>`) +
      table(['Document', 'Category', 'Added'], docs.map((d) => [safe('/files/' + d.fileId, d.title || d.name), badge(d.category), day(d.createdAt)]), 'Documents')) +
    grid(card('Tasks', table(['Task', 'Deadline', 'Status'], tasks.map((t) => [safe('/admin?tab=tasks&id=' + t.id, t.title), day(t.deadline), badge(t.status)]), 'Tasks', '<p class="hint-line">No tasks assigned.</p>')),
      card('Recent reports and submissions', table(['Record', 'Status', 'Updated'], [...reports.map((r) => ['Weekly report ' + r.week, r.status, r.updatedAt]), ...submissions.map((s) => [s.title, s.status, s.updatedAt])].map((r) => [esc(r[0]), badge(r[1]), day(r[2])]), 'Records', '<p class="hint-line">None yet.</p>')), 'two'))
  return labPage(record.name, detail)
}

async function projects(c) {
  const db = c.db, rows = (await db.list(K.project)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), students = (await db.list(K.student)).filter((s) => s.status === 'Active')
  const editing = c.params.get('edit') ? rows.find((p) => p.id === c.params.get('edit')) : null
  check(!c.params.get('edit') || editing, 'Project not found.', 404)
  const open = c.params.get('id') ? rows.find((p) => p.id === c.params.get('id')) : null
  const formHtml = (p) => form('lab.project', idField(p?.id || '') + field('title', 'Title', p?.title || '') + select('status', 'Status', projectStatuses, p?.status || 'Planned') + field('supervisor', 'Supervisor', p?.supervisor || '', 'text', false, 'maxlength="110"') +
    field('start', 'Start date', p?.start || '', 'date', false) + field('deadline', 'Deadline', p?.deadline || '', 'date', false) + field('repo', 'GitHub repository', p?.repo || '', 'url', false, 'maxlength="800"') +
    area('problem', 'Research problem', p?.problem || '') + area('objectives', 'Objectives', p?.objectives || '') + area('description', 'Description', p?.description || '') + area('methodology', 'Methodology', p?.methodology || '') + area('deliverables', 'Expected deliverables', p?.deliverables || ''), p ? 'Save project' : 'Create project')
  const done = (p) => (p.milestones || []).filter((m) => m.status === 'Completed').length
  let body = head('Projects', 'Research projects and their milestones.', '') +
    card(editing ? 'Edit project' : 'Create a project', `<details ${editing || !rows.length ? 'open' : ''}><summary>${editing ? esc(editing.title) : 'New project'}</summary>${formHtml(editing)}</details>`) +
    card('All projects', table(['Project', 'Supervisor', 'Members', 'Milestones', 'Deadline', 'Status'], rows.map((p) => [safe('/admin?tab=projects&id=' + p.id, p.title), esc(p.supervisor || '—'), esc(String((p.members || []).length)), done(p) + ' / ' + steps.length, day(p.deadline), badge(p.status)]), 'Projects', emptyState('No projects yet', 'Create the first research project above.', '', 'folder-open')))
  if (open) {
    const members = []
    for (const address of open.members || []) { const s = await db.get(K.student, studentKey(address)); if (s) members.push(s) }
    body = head(open.title, done(open) + ' of ' + steps.length + ' milestones completed', safe('/admin?tab=projects', 'All projects') + safe('/admin?tab=projects&edit=' + open.id, 'Edit project'), badge(open.status)) +
      `<dl class="lab-dl">${[['Supervisor', open.supervisor], ['Start', day(open.start)], ['Deadline', day(open.deadline)], ['Repository', open.repo ? `<a class="arrowlink" href="${esc(open.repo)}" target="_blank" rel="noopener noreferrer">GitHub ${icon('arrow-up-right', 16)}</a>` : '']].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v || '—'}</dd>`).join('')}</dl>
      ${para('Research problem:', open.problem)}${para('Objectives:', open.objectives)}${para('Description:', open.description)}${para('Methodology:', open.methodology)}${para('Expected deliverables:', open.deliverables)}` +
      card('Assigned students', table(['Student ID', 'Name', 'Team', ''], members.map((s) => [esc(s.studentId), esc(s.name), esc(s.team || '—'), form('lab.projectMembers', hidden('id', open.id) + hidden('remove', s.email), 'Remove', 'mini confirm')]), 'Assigned students') +
        `<p class="hint-line">Assign by the students' account email addresses, one per line.</p>${form('lab.projectMembers', hidden('id', open.id) + area('add', 'Add students (email addresses)', '', true, 'maxlength="2000"'), 'Assign students')}`) +
      card('Milestones', `<ol class="lab-milestones">${steps.map(([key, title], i) => { const m = open.milestones?.[i] || {}; return `<li class="lab-milestone ${m.status === 'Completed' ? 'done' : ''}"><div class="lab-milestone-head">${icon(m.status === 'Completed' ? 'circle-check' : 'clock', 18)}<div><h3>${esc(title)}</h3><p>${esc(m.status || 'Not started')}${m.updatedBy ? ' · updated ' + esc(when(m.updated)) : ''}</p></div>${badge(m.status || 'Not started')}</div>
        ${m.notes ? para('Notes:', m.notes) : ''}${m.limitations ? para('Limitations:', m.limitations) : ''}${m.evidence ? para('Evidence:', m.evidence) : ''}
        ${m.status === 'Ready for review' ? form('lab.milestoneReview', hidden('id', open.id) + hidden('step', String(i)) + hidden('decision', 'Completed') + field('note', 'Reviewer note', '', 'text', false, 'maxlength="1000"'), 'Confirm completed') + form('lab.milestoneReview', hidden('id', open.id) + hidden('step', String(i)) + hidden('decision', 'In progress') + field('note', 'What is missing', '', 'text', true, 'maxlength="1000"'), 'Return for revision') : ''}</li>` }).join('')}</ol>`)
  }
  return labPage('Projects', body)
}

async function tasks(c) {
  const db = c.db, students = (await db.list(K.student)).filter((s) => s.status === 'Active'), projects = await db.list(K.project)
  const filter = c.params.get('status') || '', page = paginate(await db.total(K.task), c.params)
  let rows = await db.page(K.task, undefined, page.offset, pageSize)
  if (filter) rows = (await db.listBy(K.task, 'status', filter)).slice(0, pageSize)
  const open = c.params.get('id') ? await db.get(K.task, c.params.get('id')) : null
  check(!c.params.get('id') || open, 'Task not found.', 404)
  const studentName = async (address) => (await db.get(K.student, studentKey(address)))?.name || address
  let body = head('Tasks', 'Assign tasks to active students and review submitted work.', '') +
    card('Assign a task', `<details><summary>New task</summary>${form('lab.task', field('title', 'Title', '') + select('student', 'Student', students.map((s) => [s.email, s.name + ' · ' + s.studentId])) + select('project', 'Project', [['', 'None'], ...projects.map((p) => [p.id, p.title])]) + select('priority', 'Priority', priorities) +
      field('start', 'Start date', '', 'date', false) + field('deadline', 'Deadline', '', 'date') + area('description', 'Description', '') + area('deliverables', 'Expected deliverables', ''), 'Assign task')}</details>`) +
    `<div class="lab-tabs">${['', 'To Do', 'In Progress', 'Submitted', 'Under Review', 'Completed'].map((s) => `<a href="/admin?tab=tasks${s ? '&status=' + encodeURIComponent(s) : ''}" ${filter === s ? 'aria-current="page"' : ''}>${s || 'All'}</a>`).join('')}</div>` +
    card('Tasks', table(['Task', 'Student', 'Deadline', 'Progress', 'Status', ''], rows.map((t) => [safe('/admin?tab=tasks&id=' + t.id, t.title), esc(students.find((s) => s.email === t.student)?.name || t.student), day(t.deadline), esc((t.progress || 0) + '%'), badge(t.status), ['Submitted', 'Under Review', 'In Progress'].includes(t.status) ? safe('/admin?tab=tasks&id=' + t.id, 'Review') : '']), 'Tasks', emptyState('No tasks yet', 'Assign the first task above.', '', 'circle-check')) + pager(page, '/admin?tab=tasks' + (filter ? '&status=' + encodeURIComponent(filter) : '')))
  if (open) {
    const record = await db.get(K.student, studentKey(open.student))
    const editable = ['Submitted', 'Under Review', 'In Progress'].includes(open.status)
    body = head(open.title, esc(record?.name || open.student) + ' · due ' + day(open.deadline), safe('/admin?tab=tasks', 'All tasks'), badge(open.status)) +
      grid(card('Task', `${para('Description:', open.description)}${para('Deliverables:', open.deliverables)}${para('Progress:', (open.progress || 0) + '%')}${open.repo ? para('Submitted link:', open.repo) : ''}${para('History:', (open.history || []).map((h) => h.status + ' (' + when(h.at) + ')').join(' → '))}`),
        card('Review', editable ? form('lab.taskReview', idField(open.id) + select('status', 'Decision', ['Under Review', 'In Progress', 'Completed'], ['Submitted', 'In Progress'].includes(open.status) ? 'Under Review' : open.status === 'Under Review' ? 'Completed' : 'In Progress') + area('feedback', 'Feedback (required for a revision request)', open.feedback || ''), 'Save review') +
          `<p class="hint-line">Only the administrator can approve a task as completed. "In Progress" returns the task to the student as a revision request.</p>` : `<p>${badge(open.status)}</p>${open.feedback ? para('Feedback:', open.feedback) : ''}`), 'two')
  }
  return labPage('Tasks', body)
}

async function reports(c) {
  const db = c.db, filter = c.params.get('status') || 'Submitted', page = paginate(await db.total(K.report), c.params)
  let rows = await db.page(K.report, undefined, page.offset, pageSize)
  if (filter) rows = (await db.listBy(K.report, 'status', filter)).slice(0, pageSize)
  const open = c.params.get('id') ? await db.get(K.report, c.params.get('id')) : null
  check(!c.params.get('id') || open, 'Report not found.', 404)
  const studentName = async (address) => (await db.get(K.student, studentKey(address)))?.name || address
  const names = await Promise.all(rows.map((r) => studentName(r.owner)))
  let body = head('Weekly reports', 'Review submitted weekly reports. Reports are due ' + weekdays[(await labSettings(db)).reportDay] + ' evening Dhaka time.', '') +
    `<div class="lab-tabs">${reportStatuses.map((s) => `<a href="/admin?tab=weekly-reports&status=${encodeURIComponent(s)}" ${filter === s ? 'aria-current="page"' : ''}>${s}</a>`).join('')}</div>` +
    card('Reports', table(['Week ending', 'Student', 'Submitted', 'Status', ''], rows.map((r, i) => [day(dueMs(r.week)), esc(names[i]), r.submittedAt ? when(r.submittedAt) : '—', badge(r.status), r.status === 'Submitted' ? safe('/admin?tab=weekly-reports&id=' + r.id, 'Review') : safe('/admin?tab=weekly-reports&id=' + r.id, 'View')]), 'Weekly reports', emptyState('No reports in this state', 'Reports appear here when students submit them.', '', 'file-text')) + pager(page, '/admin?tab=weekly-reports&status=' + encodeURIComponent(filter)))
  if (open) {
    const fields = ['activities', 'tasksCompleted', 'research', 'experiments', 'results', 'challenges', 'outcomes', 'plan']
    body = head('Weekly report · week ending ' + day(dueMs(open.week)), esc(await studentName(open.owner)), safe('/admin?tab=weekly-reports', 'All reports'), badge(open.status)) +
      grid(card('Report', `<dl class="lab-dl">${fields.map((k) => `<dt>${esc(k.replace(/[A-Z]/g, ' $&'))}</dt><dd>${esc(open[k] || '—')}</dd>`).join('')}</dl>${open.links ? para('Links:', open.links) : ''}`),
        card('Review', open.status === 'Submitted' ? form('lab.reportReview', idField(open.id) + select('status', 'Decision', ['Approved', 'Revision requested']) + area('feedback', 'Feedback (required for a revision request)', ''), 'Save review') : `<p>${badge(open.status)}</p>${open.feedback ? para('Feedback:', open.feedback) : ''}${para('Reviewed:', open.reviewedAt ? when(open.reviewedAt) : '')}`), 'two') +
      ((open.history || []).length ? card('History', table(['When', 'Status', 'By'], open.history.slice().reverse().map((h) => [when(h.at), badge(h.status), esc(h.by === open.owner ? 'Student' : 'Administrator')]), 'Report history')) : '')
  }
  return labPage('Weekly reports', body)
}

async function submissions(c) {
  const db = c.db, page = paginate(await db.total(K.submission), c.params)
  let rows = await db.page(K.submission, undefined, page.offset, pageSize)
  const open = c.params.get('id') ? await db.get(K.submission, c.params.get('id')) : null
  check(!c.params.get('id') || open, 'Submission not found.', 404)
  const studentName = async (address) => (await db.get(K.student, studentKey(address)))?.name || address
  const names = await Promise.all(rows.map((r) => studentName(r.owner)))
  let body = head('Submissions', 'Review work shared as GitHub repository links.', '') +
    card('Submissions', table(['Submission', 'Student', 'Repository', 'Status', ''], rows.map((s, i) => [safe('/admin?tab=submissions&id=' + s.id, s.title), esc(names[i]), `<a class="arrowlink" href="${esc(s.repo)}" target="_blank" rel="noopener noreferrer">GitHub ${icon('arrow-up-right', 16)}</a>`, badge(s.status), safe('/admin?tab=submissions&id=' + s.id, 'Review')]), 'Submissions', emptyState('No submissions yet', 'Student submissions appear here.', '', 'notebook-pen')) + pager(page, '/admin?tab=submissions'))
  if (open) {
    const editable = ['Pending', 'Under review', 'Revision requested'].includes(open.status)
    body = head(open.title, esc(await studentName(open.owner)), safe('/admin?tab=submissions', 'All submissions'), badge(open.status)) +
      `<p><a class="btn outline" href="${esc(open.repo)}" target="_blank" rel="noopener noreferrer">Open repository ${icon('arrow-up-right', 18)}</a></p>` +
      grid(card('Submission', `${para('Description:', open.description)}${para('Methodology:', open.methodology)}${para('Results:', open.results)}${para('Limitations:', open.limitations)}${para('Reproducibility:', open.reproducibility)}`),
        card('Review', editable ? form('lab.submissionReview', idField(open.id) + select('status', 'Decision', ['Under review', 'Revision requested', 'Accepted'], open.status === 'Pending' ? 'Under review' : 'Accepted') + area('feedback', 'Feedback (required for a revision request)', open.feedback || ''), 'Save review') : `<p>${badge(open.status)}</p>${open.feedback ? para('Feedback:', open.feedback) : ''}`), 'two') +
      ((open.versions || []).length ? card('Versions', table(['Saved', 'Status at the time', 'Feedback'], open.versions.slice().reverse().map((v) => [when(v.at), badge(v.status), esc(v.feedback || '—')]), 'Versions')) : '')
  }
  return labPage('Submissions', body)
}

async function content(c) {
  const db = c.db, [publications, datasets, resources] = await Promise.all([db.list(K.publication), db.list(K.dataset), db.list(K.resource)])
  const row = (kind, r, cells) => `<tr>${cells.map((x) => `<td>${x}</td>`).join('')}<td>${form('lab.remove', hidden('type', kind) + hidden('id', r.id), 'Remove', 'mini confirm')}</td></tr>`
  return labPage('Publications and resources', head('Publications and resources', 'Lab publications, dataset resources and research resources.') +
    grid(card('Publications', `<details><summary>Add a publication</summary>${form('lab.publication', field('title', 'Title', '') + field('authors', 'Authors', '') + field('venue', 'Venue', '') + field('year', 'Year', '', 'text', true, 'maxlength="4" inputmode="numeric"') + field('type', 'Type (article, preprint, thesis…)', '', 'text') + field('url', 'Link', '', 'url') + field('doi', 'DOI', '', 'text', false, 'maxlength="120"') + field('tags', 'Tags', '', 'text', false, 'maxlength="200"'), 'Add')}</details>` +
      table(['Title', 'Authors', 'Venue', 'Year', ''], publications.map((p) => row('publication', p, [esc(p.title) + (p.doi ? para('DOI:', p.doi) : ''), esc(p.authors), esc(p.venue), esc(p.year)])), 'Publications')),
      card('Dataset resources', `<details><summary>Add a dataset</summary>${form('lab.dataset', field('title', 'Title', '') + area('description', 'Description', '') + field('category', 'Category', '', 'text') + field('url', 'Link', '', 'url') + field('access', 'Access notes', '', 'text', false, 'maxlength="400"'), 'Add')}</details>` +
      table(['Dataset', 'Category', 'Link', ''], datasets.map((d) => row('dataset', d, [esc(d.title) + para('', d.description.slice(0, 120)), esc(d.category), d.url ? ext(d.url) : '—']))), 'Datasets')), 'two') +
    card('Research resources', `<details><summary>Add a resource</summary>${form('lab.resource', field('title', 'Title', '') + area('description', 'Description', '') + field('category', 'Category', '', 'text') + field('url', 'Link', '', 'url'), 'Add')}</details>` +
      table(['Resource', 'Category', 'Link', ''], resources.map((r) => row('resource', r, [esc(r.title) + para('', r.description.slice(0, 120)), esc(r.category), ext(r.url)])), 'Resources'))
}
async function announcements(c) {
  const rows = (await c.db.list(K.announcement)).sort((a, b) => b.createdAt - a.createdAt), teams = await c.db.list(K.team)
  return labPage('Announcements', head('Announcements', 'Posted to all active students, or to one team.', '') +
    card('Post an announcement', `<details><summary>New announcement</summary>${form('lab.announcement', field('title', 'Title', '') + select('category', 'Category', announcementCategories) + area('body', 'Text', '') + select('audience', 'Audience', [['', 'All students'], ...teams.map((t) => [t.id, t.name])]) + tick('pinned', 'Pin to the top') + select('published', 'Publish', [['yes', 'Publish now'], ['no', 'Save as unpublished']], 'yes'), 'Post')}</details>`) +
    card('All announcements', table(['Title', 'Category', 'Audience', 'Published', ''], rows.map((a) => [esc(a.title) + para('', a.body.slice(0, 120)), badge(a.category), esc(a.audience ? teams.find((t) => t.id === a.audience)?.name || 'Team' : 'All students'), a.published ? day(a.createdAt) : 'Not published', form('lab.remove', hidden('type', 'announcement') + hidden('id', a.id), 'Remove', 'mini confirm')]), 'Announcements', emptyState('No announcements yet', 'Post the first lab announcement above.', '', 'mail'))))
}

async function meetings(c) {
  const rows = (await c.db.list(K.meeting)).sort((a, b) => a.startsAt - b.startsAt), teams = await c.db.list(K.team)
  return labPage('Meetings', head('Meetings', 'Enter the time in Dhaka local time; it is stored in UTC.', '') +
    card('Schedule a meeting', `<details><summary>New meeting</summary>${form('lab.meeting', field('title', 'Title', '') + field('startsAt', 'Date and time (Dhaka)', '', 'datetime-local') + field('duration', 'Duration (minutes)', '60', 'number', true, 'min="5" max="480"') + field('location', 'Meeting link', '', 'url', false, 'maxlength="800"') + area('agenda', 'Agenda', '', false) + select('audience', 'Audience', [['', 'All students'], ...teams.map((t) => [t.id, t.name])]), 'Schedule')}</details>`) +
    card('Meetings', table(['Meeting', 'When (Dhaka)', 'Duration', 'Audience', ''], rows.map((m) => [esc(m.title) + (m.location ? '<p>' + ext(m.location, 'Join') + '</p>' : ''), when(m.startsAt), esc(m.duration + ' min'), esc(m.audience ? teams.find((t) => t.id === m.audience)?.name || 'Team' : 'All students'), form('lab.remove', hidden('type', 'meeting') + hidden('id', m.id), 'Remove', 'mini confirm')]), 'Meetings', emptyState('No meetings scheduled', 'Schedule the first lab meeting above.', '', 'calendar-days'))))
}

async function teams(c) {
  const rows = await c.db.list(K.team), students = await c.db.list(K.student)
  return labPage('Teams', head('Research teams', 'Students are assigned to a team from their record.', '') +
    card('Create a team', `<details><summary>New team</summary>${form('lab.team', field('name', 'Team name', '') + field('lead', 'Team lead', '', 'text', false, 'maxlength="110"') + area('description', 'Description', '', false), 'Create team')}</details>`) +
    card('Teams', table(['Team', 'Lead', 'Members', ''], rows.map((t) => [esc(t.name) + (t.description ? para('', t.description) : ''), esc(t.lead || '—'), esc(String(students.filter((s) => s.team === t.name).length)), students.some((s) => s.team === t.name) ? '<span class="hint-line">Reassign members first</span>' : form('lab.remove', hidden('type', 'team') + hidden('id', t.id), 'Remove', 'mini confirm')]), 'Teams', emptyState('No teams yet', 'Create the first research team above.', '', 'users'))))
}

async function documents(c) {
  const db = c.db, page = paginate(await db.total(K.document), c.params), rows = await db.page(K.document, undefined, page.offset, pageSize)
  const name = async (address) => (await db.get(K.student, studentKey(address)))?.name || address
  const names = await Promise.all(rows.map((d) => name(d.student)))
  return labPage('Internship documents', head('Internship documents', 'Documents are uploaded from a student\'s record (Students → Manage).') +
    card('Documents', table(['Document', 'Student', 'Category', 'Added by', 'Added'], rows.map((d, i) => [safe('/files/' + d.fileId, d.title || d.name), esc(names[i]), badge(d.category), esc(isAdmin(d.uploadedBy) ? 'Administrator' : 'Student'), day(d.createdAt)]), 'Documents', emptyState('No documents yet', '', '', 'file-text')) + pager(page, '/admin?tab=documents')))
}

async function audit(c) {
  const page = paginate(await c.db.total(K.audit), c.params), rows = await c.db.page(K.audit, undefined, page.offset, pageSize)
  return labPage('Audit history', head('Audit history', 'Every administrative operation, with the actor, target and time. Records are never edited by the interface.') +
    card('Administrative actions', table(['When', 'Action', 'Target', 'Detail'], rows.map((a) => [when(a.at), esc(a.event), esc(a.target || '—'), esc(a.detail || '—')]), 'Audit history', emptyState('No actions recorded yet', '', '', 'history')) + pager(page, '/admin?tab=audit')))
}

async function settings(c) {
  const s = await labSettings(c.db)
  return labPage('Lab settings', head('Lab settings', 'Settings apply to the whole lab.') +
    card('Weekly report deadline', `<p>Default: Sunday, 11:59 PM Bangladesh time. Students see the deadline on their dashboard; overdue reminders are sent by the daily schedule.</p>` +
      form('lab.settings', select('reportDay', 'Weekday', weekdays.map((w, i) => [String(i), w]), String(s.reportDay)) + field('reportTime', 'Time (24-hour)', s.reportTime, 'time'), 'Save deadline')))
}

export async function labAdmin(c) {
  check(isAdmin(c.user), 'Administrator access required.', 403)
  const tab = tabs.includes(c.params.get('tab')) ? c.params.get('tab') : 'overview'
  c.lab = true
  return ({ overview, students, projects, tasks, 'weekly-reports': reports, submissions, 'lab-content': content, announcements, meetings, teams, documents, audit, settings })[tab](c)
}

// Added to Account → Security: the mandatory password change notice and the
// administrator's multi-factor authentication enrolment.
export async function labSecurity(c, p) {
  const extra = []
  if (c.gate === 'password') extra.push(`<div class="notice" role="status">${icon('lock-keyhole')}<span>Your account was provisioned with a temporary password. Set your own password below to continue. It must differ from the temporary one.</span></div>`)
  // The second factor is enrolled after the password change; the server refuses it before that.
  if (c.labRole === 'admin' && c.gate !== 'password') {
    const account = await c.db.get('account', hash(c.user))
    extra.push(account?.mfa?.enrolled
      ? card('Multi-factor authentication', `<p>${icon('circle-check')} An authenticator app is enrolled. ${account.mfa.recovery?.length || 0} recovery code(s) remain; each can be used once.</p>`)
      : card('Multi-factor authentication (required for administrators)', `<p>Administrators must enrol an authenticator app. Have your device ready; recovery codes are shown once after confirmation.</p><div data-mfa-setup>${form('lab.mfaSetup', '', 'Set up authenticator')}</div>`))
  }
  return extra.length ? { ...p, body: p.body + `<div class="lab">${extra.join('')}</div>` } : p
}
