import { esc, icon, link, button, form, field, select, tick, hidden, when, day, safeUrl } from './ui.mjs'
import { cfg, check } from './db.mjs'
import {
  kinds, steps, skills, skillLevels, priorities, taskStatuses, reportStatuses, submissionStatuses, experimentOutcomes, ideaStatuses,
  announcementCategories, weekdays, labSettings, labRole, paginate, pager, weekEnding, weekStart, dueMs, overdue, fmt, dhakaDate, isAdmin, studentKey, milestoneStatuses,
} from './lab-data.mjs'
import { labPage, head, stats, badge, emptyState, table, card, grid, avatar, area, para, list, uploadButton } from './lab-ui.mjs'
import { storageMode } from './storage.mjs'
import { labAdmin, labSecurity } from './lab-admin.mjs'
import { login as loginPage } from './portal.mjs'

// Student-facing pages of the research lab. Every page shows stored data or an
// explicit empty state; nothing is generated to fill a widget.
const K = kinds
const safe = (href, label) => link(href, label)
const ext = (url, label = 'Open') => (safeUrl(url) ? `<a class="arrowlink" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('arrow-up-right', 16)}</a>` : esc(label))
const yes = (v) => (v === 'yes' ? 'Yes' : 'No')
const pct = (done, total) => (total ? Math.round((done / total) * 100) : 0) + '%'
const progress = (project) => pct((project.milestones || []).filter((m) => m.status === 'Completed').length, steps.length)
const newest = (rows, key = 'createdAt') => rows.sort((a, b) => (b[key] || b.changed) - (a[key] || a.changed))

async function context(c) {
  const me = await c.db.get(K.student, studentKey(c.user))
  check(me, 'Student record not found.', 404)
  const profile = (await c.db.get(K.profile, me.id)) || {}
  return { me, profile, name: profile.name || me.name }
}
const greeting = () => {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', hour: 'numeric', hour12: false }).format(new Date()))
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

export async function labDashboard(c) {
  const db = c.db, { me, profile, name } = await context(c)
  const settings = await labSettings(db)
  const [tasks, projects, reports, submissions, activityRows, announcements, meetings, docs] = await Promise.all([
    db.list(K.task, c.user), db.list(K.member, c.user), db.list(K.report, c.user, 12), db.list(K.submission, c.user, 6),
    db.list(K.activity, c.user, 8), db.list(K.announcement), db.list(K.meeting), db.list(K.document, c.user),
  ])
  const now = Date.now(), week = weekEnding(now, settings.reportDay)
  const active = tasks.filter((t) => t.status !== 'Completed'), done = tasks.filter((t) => t.status === 'Completed')
  const soon = active.filter((t) => t.deadline && Date.parse(t.deadline) <= Date.now() + 7 * 86400000).sort((a, b) => a.deadline.localeCompare(b.deadline))
  const report = reports.find((r) => r.week === week)
  const reportLabel = report ? report.status : 'Not started'
  const assigned = []
  for (const m of projects) { const p = await db.get(K.project, m.project); if (p) assigned.push(p) }
  const visible = announcements.filter((a) => a.published && (!a.audience || a.audience === me.team)).sort((a, b) => (b.pinned === true) - (a.pinned === true) || b.createdAt - a.createdAt)
  const upcoming = meetings.filter((m) => m.startsAt > now && (!m.audience || m.audience === me.team)).sort((a, b) => a.startsAt - b.startsAt).slice(0, 3)
  const filled = ['name', 'phone', 'institution', 'department', 'qualification', 'interests', 'biography', 'languages', 'github', 'linkedin'].filter((k) => profile[k]).length + (profile.photo ? 1 : 0)
  const completion = pct(filled, 11)
  const reportDue = dueMs(week, settings.reportTime)
  const body = `
    <div class="lab-greeting">${avatar(profile, name)}<div><p class="kicker">${esc(me.role)} · ${esc(me.studentId)}</p><h1>${greeting()}, ${esc(name.split(' ')[0])}</h1>
      <p>${esc(me.team ? 'Team ' + me.team + ' · ' : '')}Supervisor: ${esc(me.supervisor || 'not assigned yet')}</p></div>
      <div class="lab-actions">${safe('/lab/profile', 'My profile')}${safe('/lab/reports/' + week, 'Weekly report')}</div></div>
    ${stats([
      ['Active tasks', active.length, '/lab/tasks'], ['Completed tasks', done.length, '/lab/tasks'], ['Projects', assigned.length, '/lab/projects'],
      ['Report for week ending ' + day(dueMs(week)), reportLabel, '/lab/reports/' + week],
    ])}
    ${grid(
      card('Upcoming deadlines', table(['Task', 'Due', 'Status'], soon.slice(0, 5).map((t) => [safe('/lab/tasks/' + t.id, t.title), day(t.deadline), badge(t.status)]), 'Upcoming deadlines',
        emptyState('No deadlines in the next seven days', 'Task deadlines appear here.', safe('/lab/tasks', 'View my tasks'), 'calendar-days'))),
      card('This week\'s report', `<p>${reportLabel} for the week of ${day(dueMs(weekStart(week)))} – ${day(reportDue)}.</p><p>Due ${esc(weekdays[settings.reportDay])} ${esc(settings.reportTime)} Dhaka time${reportDue < now && report?.status !== 'Approved' && report?.status !== 'Submitted' ? ' · <strong>overdue</strong>' : ''}.</p>${report?.feedback ? para('Feedback:', report.feedback) : ''}${safe('/lab/reports/' + week, report?.status === 'Draft' || report?.status === 'Revision requested' ? 'Continue the report' : 'Open the report')}`),
      card('Assigned projects', table(['Project', 'Progress', 'Deadline'], assigned.map((p) => [safe('/lab/projects/' + p.id, p.title), progress(p), day(p.deadline)]), 'Assigned projects',
        emptyState('No project assigned yet', 'Your supervisor will assign you to a project.', '', 'folder-open'))),
      'two',
    )}
    ${grid(
      card('Recent submissions', table(['Submission', 'Status', 'Updated'], newest(submissions).map((s) => [safe('/lab/submissions/' + s.id, s.title), badge(s.status), day(s.updatedAt)]), 'Recent submissions',
        emptyState('No submissions yet', 'Submit your GitHub repositories for review.', safe('/lab/submissions', 'Make a submission'), 'notebook-pen'))),
      card('Recent activity', list(newest(activityRows).map((a) => `${esc(a.text)} <small>${when(a.at)}</small>`))),
      'two',
    )}
    ${grid(
      card('Lab announcements', list(visible.slice(0, 3).map((a) => `<strong>${esc(a.title)}</strong> <small>${esc(a.category)} · ${day(a.createdAt)}</small>${a.pinned ? ' ' + badge('Pinned') : ''}`)), safe('/lab/announcements', 'All announcements')),
      card('Upcoming meetings', list(upcoming.map((m) => `<strong>${esc(m.title)}</strong><br>${esc(when(m.startsAt))}${m.location ? '<br>' + ext(m.location, 'Join') : ''}`)), safe('/lab/calendar', 'Calendar')),
      card('Profile completion', `<p class="lab-progress" role="img" aria-label="Profile ${completion} complete"><span style="width:${completion}"></span></p><p>${completion} complete. ${completion === '100%' ? 'Thank you.' : 'A complete profile helps your supervisor and team.'}</p>${safe('/lab/profile', completion === '100%' ? 'View profile' : 'Complete my profile')}${docs.length ? `<p class="hint-line">${docs.length} document(s) in <a href="/lab/documents">Internship Documents</a>.</p>` : ''}`),
    )}`
  return labPage('Dashboard', body, 'Your research lab workspace.')
}

async function tasks(c, id) {
  const db = c.db
  if (!id) {
    const [rows, projects] = await Promise.all([db.list(K.task, c.user), db.list(K.project)])
    return labPage('My tasks', head('My tasks', 'Tasks assigned to you by your supervisor or the administrator.') +
      table(['Task', 'Project', 'Priority', 'Deadline', 'Progress', 'Status'], newest(rows).map((t) => [safe('/lab/tasks/' + t.id, t.title), esc(projects.find((p) => p.id === t.project)?.title || '—'), badge(t.priority), day(t.deadline), esc((t.progress || 0) + '%'), badge(t.status)]), 'My tasks',
        emptyState('No tasks yet', 'When a task is assigned it will appear here with its deadline and deliverables.', '', 'circle-check')))
  }
  const task = await db.get(K.task, id)
  check(task && task.owner === c.user, 'Task not found.', 404)
  const project = task.project ? await db.get(K.project, task.project) : null
  let actions = ''
  if (task.status === 'To Do') actions += form('lab.taskStart', hidden('id', task.id), 'Start task')
  if (['To Do', 'In Progress'].includes(task.status)) actions += card('Update progress', form('lab.taskProgress', hidden('id', task.id) + field('progress', 'Progress (%)', task.progress || 0, 'number', true, 'min="0" max="100" step="5"'), 'Save progress'))
  if (task.status === 'In Progress') actions += card('Submit for review', form('lab.taskSubmit', hidden('id', task.id) + field('repo', 'GitHub repository or commit link', task.repo || '', 'url', true, 'placeholder="https://github.com/user/repository" maxlength="800"') + area('note', 'Notes for the reviewer', '', false, 'maxlength="500"'), 'Submit task'))
  const body = head(task.title, (project ? 'Project: ' + project.title + ' · ' : '') + 'Assigned ' + when(task.createdAt), safe('/lab/tasks', 'All my tasks'), badge(task.status)) +
    grid(card('Details', `<dl class="lab-dl"><dt>Priority</dt><dd>${badge(task.priority)}</dd><dt>Start</dt><dd>${day(task.start)}</dd><dt>Deadline</dt><dd>${day(task.deadline)}${overdue(Date.parse(task.deadline)) && task.status !== 'Completed' ? ' ' + badge('Overdue') : ''}</dd><dt>Progress</dt><dd><p class="lab-progress"><span style="width:${task.progress || 0}%"></span></p>${task.progress || 0}%</dd></dl>${para('Description:', task.description)}${para('Deliverables:', task.deliverables)}${task.repo ? '<p>Submitted link: ' + ext(task.repo, 'GitHub') + '</p>' : ''}`),
      card('Supervisor feedback', task.feedback ? `<blockquote class="lab-quote">${esc(task.feedback)}</blockquote><small>${esc(when(task.feedbackAt))}</small>` : emptyState('No feedback yet', 'Feedback appears after you submit the task for review.', '', 'history')), 'two') +
    card('History', table(['When', 'Change', 'By'], (task.history || []).map((h) => [when(h.at), badge(h.status), esc(h.by === c.user ? 'You' : 'Supervisor')]).reverse(), 'Task history')) + actions
  return labPage(task.title, body)
}

async function projects(c, id) {
  const db = c.db
  const memberships = await db.list(K.member, c.user)
  const mine = []
  for (const m of memberships) { const p = await db.get(K.project, m.project); if (p) mine.push(p) }
  if (!id) return labPage('My projects', head('My projects', 'Research projects you are assigned to.') + (mine.length
    ? grid(mine.map((p) => card(p.title, `<p>${badge(p.status)} ${p.deadline ? 'Deadline ' + day(p.deadline) : ''}</p><p>${esc(p.problem)}</p><p class="lab-progress" role="img" aria-label="${progress(p)} of milestones completed"><span style="width:${progress(p)}"></span></p><p>${progress(p)} of the research-to-product milestones completed · Supervisor: ${esc(p.supervisor || 'to be assigned')}</p>${safe('/lab/projects/' + p.id, 'Open project')}`)).join(''), 'three')
    : emptyState('No project assigned yet', 'Your supervisor assigns you to projects. You will be notified when that happens.', '', 'folder-open')))
  const project = mine.find((p) => p.id === id)
  check(project, 'Project not found.', 404)
  const rows = steps.map(([key, title, description], i) => {
    const m = project.milestones?.[i] || { status: 'Not started' }
    const formHtml = form('lab.milestone', hidden('project', project.id) + hidden('step', String(i)) +
      select('status', 'Status', milestoneStatuses.slice(0, 3), m.status) + field('evidence', 'Evidence link (GitHub, dataset or document)', m.evidence || '', 'url', false, 'maxlength="800"') +
      area('notes', 'Notes: what was done, with results', m.notes || '', false) + area('limitations', 'Limitations and negative results', m.limitations || '', false), 'Save milestone')
    return `<li class="lab-milestone ${m.status === 'Completed' ? 'done' : ''}"><div class="lab-milestone-head">${icon(m.status === 'Completed' ? 'circle-check' : 'clock', 18)}<div><h3>${esc(title)}</h3><p>${esc(description)}</p></div>${badge(m.status)}</div>
      ${m.notes ? para('Notes:', m.notes) : ''}${m.limitations ? para('Limitations:', m.limitations) : ''}${m.evidence ? '<p>' + ext(m.evidence, 'Evidence') + '</p>' : ''}
      ${m.reviewNote ? para('Reviewer note:', m.reviewNote) : ''}${m.status !== 'Completed' ? `<details><summary>Update</summary>${formHtml}</details>` : ''}</li>`
  })
  const body = head(project.title, (project.deadline ? 'Deadline ' + day(project.deadline) : ''), safe('/lab/projects', 'All my projects'), badge(project.status)) +
    grid(card('Overview', `${para('Research problem:', project.problem)}${para('Objectives:', project.objectives)}${para('Description:', project.description)}${para('Methodology:', project.methodology)}${para('Expected deliverables:', project.deliverables)}${para('Supervisor:', project.supervisor)}${para('Start date:', day(project.start))}${project.repo ? '<p>' + ext(project.repo, 'Project repository') + '</p>' : ''}`),
      card('Research-to-product workflow', `<p class="lab-progress" role="img" aria-label="${progress(project)} of milestones completed"><span style="width:${progress(project)}"></span></p><p>${progress(project)} of ${steps.length} milestones completed. Completion of each milestone is confirmed by the administrator.</p>`), 'two') +
    `<ol class="lab-milestones">${rows.join('')}</ol>`
  return labPage(project.title, body)
}

function reportForm(week, report, settings, readOnly) {
  const v = (k) => esc(report?.[k] || '')
  const fields = hidden('week', week) + hidden('mode', 'submit') +
    area('activities', 'Completed activities', report?.activities || '', true, 'maxlength="3000"') + area('tasksCompleted', 'Tasks completed', report?.tasksCompleted || '', true, 'maxlength="1000"') +
    area('research', 'Research conducted', report?.research || '', true, 'maxlength="3000"') + area('experiments', 'Experiments run', report?.experiments || '', false, 'maxlength="3000"') +
    area('results', 'Results and evidence', report?.results || '', false, 'maxlength="3000"') + area('challenges', 'Challenges', report?.challenges || '', false, 'maxlength="2000"') +
    area('outcomes', 'Learning outcomes', report?.outcomes || '', true, 'maxlength="2000"') + area('plan', 'Next week\'s plan', report?.plan || '', true, 'maxlength="2000"') +
    field('links', 'GitHub or supporting links (one per line)', report?.links || '', 'text', false, 'maxlength="800"')
  if (readOnly) return ''
  return form('lab.report', fields, 'Submit report') .replace('</form>', `<button type="button" class="btn outline" data-draft>Save draft</button></form>`)
}
async function reports(c, week) {
  const db = c.db, settings = await labSettings(db), current = weekEnding(Date.now(), settings.reportDay)
  const rows = newest(await db.list(K.report, c.user))
  if (week) {
    const report = rows.find((r) => r.week === week) || null
    const editable = !report || ['Draft', 'Revision requested'].includes(report.status)
    const body = head('Weekly report · week ending ' + day(dueMs(week)), 'Week of ' + day(dueMs(weekStart(week))) + ' – ' + day(dueMs(week)) + ' · Due ' + weekdays[settings.reportDay] + ' ' + settings.reportTime + ' Dhaka time', safe('/lab/reports', 'All reports')) +
      (report ? `<p>${badge(report.status)}${report.submittedAt ? ' Submitted ' + esc(when(report.submittedAt)) : ''}</p>` : '') +
      (report?.feedback ? card('Reviewer feedback', `<blockquote class="lab-quote">${esc(report.feedback)}</blockquote>`) : '') +
      card(editable ? (report ? 'Continue the report' : 'Write the report') : 'Report content', editable ? reportForm(week, report, settings, false) :
        `<dl class="lab-dl">${['activities', 'tasksCompleted', 'research', 'experiments', 'results', 'challenges', 'outcomes', 'plan'].map((k) => `<dt>${esc(k.replace(/[A-Z]/g, ' $&'))}</dt><dd>${esc(report[k] || '—')}</dd>`).join('')}</dl>${report.links ? '<p>' + ext(report.links.split(/\s+/)[0], 'Links') + '</p>' : ''}`) +
      ((report?.history || []).length ? card('History', table(['When', 'Status', 'By'], report.history.slice().reverse().map((h) => [when(h.at), badge(h.status), esc(h.by === c.user ? 'You' : 'Supervisor')]), 'Report history')) : '')
    return labPage('Weekly report', body)
  }
  const tableRows = rows.map((r) => [safe('/lab/reports/' + r.week, 'Week ending ' + day(dueMs(r.week))), badge(r.status), r.submittedAt ? when(r.submittedAt) : '—', r.feedback ? esc(r.feedback.slice(0, 80)) + (r.feedback.length > 80 ? '…' : '') : '—'])
  const due = dueMs(current, settings.reportTime), existing = rows.find((r) => r.week === current)
  return labPage('Weekly reports', head('Weekly reports', 'Reports are due ' + weekdays[settings.reportDay] + ' at ' + settings.reportTime + ' Dhaka time. Earlier reports and their reviews are kept.') +
    card('Current week · ending ' + day(due), `<p>${existing ? badge(existing.status) : badge('Not started')} · Due ${esc(when(due))}</p>${safe('/lab/reports/' + current, existing && !['Draft', 'Revision requested'].includes(existing.status) ? 'Open the report' : 'Write or continue the report')}`) +
    card('All reports', table(['Week', 'Status', 'Submitted', 'Feedback'], tableRows, 'Weekly reports', emptyState('No reports yet', 'Your weekly reports and their reviews will be listed here.', '', 'file-text'))))
}

async function submissions(c, id) {
  const db = c.db
  const [rows, projects, memberships] = await Promise.all([db.list(K.submission, c.user), db.list(K.project), db.list(K.member, c.user)])
  c.projects = projects.filter((p) => memberships.some((m) => m.project === p.id))
  rows.sort((a, b) => (b.updatedAt || b.changed) - (a.updatedAt || a.changed))
  if (id) {
    const s = rows.find((x) => x.id === id)
    check(s, 'Submission not found.', 404)
    const editable = ['Pending', 'Revision requested'].includes(s.status)
    const edit = `<details ${s.status === 'Revision requested' ? 'open' : ''}><summary>Revise and resubmit</summary>${submissionForm(c, s)}</details>`
    const body = head(s.title, when(s.createdAt), safe('/lab/submissions', 'All submissions'), badge(s.status)) +
      grid(card('Submission', `${para('Project:', (await db.get(K.project, s.project))?.title || s.project)}<p>Repository: ${ext(s.repo, 'GitHub')}</p>${para('Description:', s.description)}${para('Methodology:', s.methodology)}${para('Results:', s.results)}${para('Limitations:', s.limitations)}${para('Reproducibility:', s.reproducibility)}`),
        card('Review', s.feedback ? `<blockquote class="lab-quote">${esc(s.feedback)}</blockquote><small>${esc(when(s.reviewedAt))}</small>` : emptyState('Awaiting review', 'Feedback from the supervisor or administrator will appear here.', '', 'history')), 'two') +
      ((s.versions || []).length ? card('Previous versions', table(['Saved', 'Status at the time', 'Feedback'], s.versions.slice().reverse().map((v) => [when(v.at), badge(v.status), esc(v.feedback || '—')]), 'Previous versions')) : '') +
      (editable ? edit : '')
    return labPage(s.title, body)
  }
  return labPage('Submissions', head('Submissions', 'Share your work as a GitHub repository link. Each revision keeps the previous version and review history.') +
    card('New submission', `<details><summary>Submit a repository</summary>${submissionForm(c)}</details>`) +
    card('My submissions', table(['Submission', 'Project', 'Status', 'Updated'], rows.map((s) => [safe('/lab/submissions/' + s.id, s.title), esc(s.project), badge(s.status), day(s.updatedAt)]), 'Submissions', emptyState('No submissions yet', 'Submit a GitHub repository to have your work reviewed.', '', 'notebook-pen'))))
}
function submissionForm(c, s) {
  const projects = c.projects || []
  const options = [['', 'None'], ...projects.map((p) => [p.id, p.title])]
  return form('lab.submission', hidden('id', s?.id || '') + field('title', 'Title', s?.title || '') + select('project', 'Project', options, s?.project || '') +
    field('repo', 'GitHub repository link', s?.repo || '', 'url', true, 'placeholder="https://github.com/user/repository" maxlength="800"') + area('description', 'Description', s?.description || '') +
    area('methodology', 'Methodology', s?.methodology || '') + area('results', 'Results', s?.results || '') + area('limitations', 'Limitations', s?.limitations || '', false) + area('reproducibility', 'Reproducibility instructions', s?.reproducibility || '', false),
    s ? 'Resubmit for review' : 'Submit')
}

async function calendar(c) {
  const db = c.db, { me } = await context(c), settings = await labSettings(db), now = Date.now()
  const [meetings, tasks] = await Promise.all([db.list(K.meeting), db.list(K.task, c.user)])
  const relevant = meetings.filter((m) => !m.audience || m.audience === me.team).sort((a, b) => a.startsAt - b.startsAt)
  const upcoming = relevant.filter((m) => m.startsAt + m.duration * 60000 > now).slice(0, 10)
  const week = weekEnding(now, settings.reportDay)
  const deadlines = [
    ...tasks.filter((t) => t.deadline && t.status !== 'Completed').map((t) => ({ title: 'Task: ' + t.title, at: Date.parse(t.deadline), href: '/lab/tasks/' + t.id })),
    { title: 'Weekly report for the week ending ' + day(dueMs(week)), at: dueMs(week, settings.reportTime), href: '/lab/reports/' + week },
    ...relevant.filter((m) => m.startsAt > now).map((m) => ({ title: 'Meeting: ' + m.title, at: m.startsAt, href: '/lab/calendar' })),
  ].sort((a, b) => a.at - b.at)
  return labPage('Calendar', head('Calendar', 'Meetings, task deadlines and report deadlines. All times are Dhaka time.') +
    grid(card('Upcoming meetings', list(upcoming.map((m) => `<strong>${esc(m.title)}</strong><br>${esc(when(m.startsAt))} · ${m.duration} minutes${m.location ? '<br>' + ext(m.location, 'Join the meeting') : ''}${m.agenda ? '<br><span class="hint-line">' + esc(m.agenda) + '</span>' : ''}`)), '', 'Upcoming meetings', 'calendar-days'),
      card('Deadlines', table(['What', 'When'], deadlines.slice(0, 12).map((d) => [safe(d.href, d.title), when(d.at) + (d.at < now ? ' · overdue' : '')]), 'Deadlines', emptyState('No deadlines', 'Deadlines appear as tasks and meetings are scheduled.', '', 'clock'))), 'two'))
}

async function experiments(c) {
  const db = c.db, rows = newest(await db.list(K.experiment, c.user)), editing = c.params.get('edit') ? rows.find((r) => r.id === c.params.get('edit')) : null
  check(!c.params.get('edit') || editing, 'Experiment not found.', 404)
  const members = await db.list(K.member, c.user), projects = []
  for (const m of members) { const p = await db.get(K.project, m.project); if (p) projects.push(p) }
  const formHtml = `<details ${editing || !rows.length ? 'open' : ''}><summary>${editing ? 'Edit experiment' : 'Record an experiment'}</summary>${form('lab.experiment', hidden('id', editing?.id || '') + field('title', 'Title', editing?.title || '') +
    select('project', 'Project', [['', 'None'], ...projects.map((p) => [p.id, p.title])], editing?.project || '') + field('date', 'Date', editing?.date || dhakaDate(Date.now()), 'date') + select('outcome', 'Outcome', experimentOutcomes, editing?.outcome || 'Inconclusive') +
    area('hypothesis', 'Hypothesis', editing?.hypothesis || '') + area('method', 'Method', editing?.method || '') + field('dataset', 'Dataset', editing?.dataset || '', 'text', false, 'maxlength="500"') + area('results', 'Results (what was measured)', editing?.results || '') +
    area('limitations', 'Limitations', editing?.limitations || '', false) + field('evidence', 'Evidence link (repository, notebook or log)', editing?.evidence || '', 'url', false, 'maxlength="800"'), editing ? 'Save changes' : 'Record experiment')}</details>`
  return labPage('Research experiments', head('Research experiments', 'Record every experiment, including negative and inconclusive results, with its evidence.') + card('Record', formHtml) +
    card('My experiments', table(['Experiment', 'Project', 'Outcome', 'Date'], rows.map((e) => [safe('/lab/experiments?edit=' + e.id, e.title) + para('', e.results.slice(0, 160)), esc(projects.find((p) => p.id === e.project)?.title || '—'), badge(e.outcome), day(dueMs(e.date))]), 'Experiments', emptyState('No experiments recorded', 'Record your first experiment with its hypothesis, method and results.', '', 'cpu'))))
}

async function ideas(c) {
  const rows = newest(await c.db.list(K.idea, c.user)), editing = c.params.get('edit') ? rows.find((r) => r.id === c.params.get('edit')) : null
  check(!c.params.get('edit') || editing, 'Idea not found.', 404)
  return labPage('Research ideas', head('Research ideas', 'Propose research problems and approaches. The administrator may adopt an idea as a project.') +
    card('Propose an idea', `<details ${editing || !rows.length ? 'open' : ''}><summary>${editing ? 'Edit idea' : 'New idea'}</summary>${form('lab.idea', hidden('id', editing?.id || '') + field('title', 'Title', editing?.title || '') + area('summary', 'Summary', editing?.summary || '') + area('problem', 'Problem', editing?.problem || '', false) + area('approach', 'Approach', editing?.approach || '', false), editing ? 'Save changes' : 'Record idea')}</details>`) +
    card('My ideas', table(['Idea', 'Status', 'Updated'], rows.map((i) => [safe('/lab/ideas?edit=' + i.id, i.title) + para('', i.summary.slice(0, 160)), badge(i.status), day(i.updatedAt)]), 'Ideas', emptyState('No ideas yet', 'Record a research problem you would like to investigate.', '', 'compass'))))
}

async function publications(c) {
  const rows = newest(await c.db.list(K.publication))
  return labPage('Publications', head('Publications', 'Publications of the AI4BD Research Lab.') + table(['Title', 'Authors', 'Venue', 'Year', 'Link'], rows.map((p) => [esc(p.title) + (p.tags ? para('Tags:', p.tags) : '') + (p.doi ? para('DOI:', p.doi) : ''), esc(p.authors), esc(p.venue), esc(p.year), p.url ? ext(p.url) : '—']), 'Publications', emptyState('No publications listed yet', 'Lab publications will appear here.', '', 'book-open')))
}
async function datasets(c) {
  const rows = newest(await c.db.list(K.dataset))
  return labPage('Dataset resources', head('Dataset resources', 'Datasets approved for use in lab research.') + (rows.length ? grid(rows.map((d) => card(d.title, `<p>${esc(d.description)}</p><p>${badge(d.category)}</p>${d.access ? para('Access:', d.access) : ''}${ext(d.url, 'Open dataset')}`)).join(''), 'three') : emptyState('No datasets yet', 'Dataset resources will appear here when the administrator adds them.', '', 'chart-no-axes-combined')))
}
async function announcements(c) {
  const { me } = await context(c)
  const rows = (await c.db.list(K.announcement)).filter((a) => a.published && (!a.audience || a.audience === me.team)).sort((a, b) => (b.pinned === true) - (a.pinned === true) || b.createdAt - a.createdAt)
  return labPage('Announcements', head('Lab announcements', 'Research, meetings, deadlines, internship updates and learning opportunities.') + (rows.length ? `<div class="lab-feed">${rows.map((a) => `<article class="lab-card"><div class="lab-card-head"><h2>${esc(a.title)}</h2>${badge(a.category)}</div><p class="hint-line">${day(a.createdAt)}${a.pinned ? ' · Pinned' : ''}</p><p>${esc(a.body)}</p></article>`).join('')}</div>` : emptyState('No announcements yet', 'Lab announcements will appear here.', '', 'mail')))
}
async function team(c) {
  const db = c.db, { me } = await context(c)
  const [teams, students, profiles, skillRows] = await Promise.all([db.list(K.team), db.list(K.student), db.list(K.profile), db.list(K.skill)])
  const byTeam = new Map(teams.map((t) => [t.name, []]))
  const unassigned = []
  for (const s of students) { if (s.status !== 'Active') continue; (byTeam.get(s.team) || unassigned).push(s) }
  const member = (s) => {
    const p = profiles.find((x) => x.owner === s.owner) || {}, skillsOf = skillRows.filter((k) => k.owner === s.owner)
    return `<li><div class="lab-member">${avatar(p, p.name || s.name)}<div><strong>${esc(p.name || s.name)}</strong> <small>${esc(s.studentId)}${s.id === me.id ? ' · you' : ''}</small><p class="hint-line">${esc(p.interests || 'Research interests not added yet')}</p><p class="hint-line">${skillsOf.map((k) => esc(k.skill) + (k.verified ? ' ✓' : '')).join(' · ')}</p><p class="lab-links">${p.github ? ext(p.github, 'GitHub') : ''}${p.linkedin ? ext(p.linkedin, 'LinkedIn') : ''}</p></div></div></li>`
  }
  const body = teams.map((t) => card(t.name, `${t.lead ? para('Lead:', t.lead) : ''}${t.description ? `<p class="hint-line">${esc(t.description)}</p>` : ''}<ul class="lab-members">${(byTeam.get(t.name) || []).map(member).join('')}</ul>`)).join('') +
    (unassigned.length ? card('Not yet assigned to a team', `<ul class="lab-members">${unassigned.map(member).join('')}</ul>`) : '')
  return labPage('Team directory', head('Team directory', 'Members of the AI4BD Research Lab. Contact details stay private; professional links are shown when a member adds them.'), body || emptyState('No teams yet', 'Teams appear here once the administrator creates them.'))
}
async function resources(c) {
  const rows = newest(await c.db.list(K.resource))
  return labPage('Research resources', head('Research resources', 'Guides, templates and references for lab research.') + (rows.length ? grid(rows.map((r) => card(r.title, `<p>${esc(r.description)}</p><p>${badge(r.category)}</p>${ext(r.url, 'Open resource')}`)).join(''), 'three') : emptyState('No resources yet', 'Research resources will appear here when the administrator adds them.', '', 'library')))
}

async function profile(c) {
  const { me, profile } = await context(c)
  const editable = form('lab.profile', field('name', 'Full name', profile.name || '') + field('phone', 'Phone', profile.phone || '', 'tel', false, 'maxlength="32"') + field('institution', 'Institution', profile.institution || '', 'text', false, 'maxlength="180"') +
    field('department', 'Academic department', profile.department || '', 'text', false, 'maxlength="120"') + field('qualification', 'Educational qualification', profile.qualification || '', 'text', false, 'maxlength="120"') +
    area('interests', 'Research interests', profile.interests || '', false, 'maxlength="600"') + area('biography', 'Professional biography', profile.biography || '', false, 'maxlength="2000"') + field('languages', 'Programming languages', profile.languages || '', 'text', false, 'maxlength="300"') +
    field('github', 'GitHub profile', profile.github || '', 'url', false, 'placeholder="https://github.com/username" maxlength="800"') + field('linkedin', 'LinkedIn', profile.linkedin || '', 'url', false, 'maxlength="800"') +
    field('researchgate', 'ResearchGate', profile.researchgate || '', 'url', false, 'maxlength="800"') + field('orcid', 'ORCID iD', profile.orcid || '', 'text', false, 'maxlength="40"') + field('portfolio', 'Portfolio', profile.portfolio || '', 'url', false, 'maxlength="800"'), 'Save profile')
  const photo = `<div class="lab-photo">${avatar(profile, profile.name || me.name)}<div>${storageMode === 'unavailable' ? '<p class="hint-line">Photo upload is not configured on this deployment.</p>' : uploadButton('photo', 'Upload photo', 'data-accept="image/jpeg,image/png,image/webp"')}${profile.photo ? form('lab.photoClear', '', 'Remove photo', 'mini') : ''}<p class="hint-line">JPEG, PNG or WebP, up to 2 MB. Photos are private.</p></div></div>`
  const body = head('My profile', 'Your profile is visible to the administrator and, except for contact details, to other lab members.') +
    grid(card('Profile photo', photo) + card('Edit my details', editable),
      card('Administrator record', `<dl class="lab-dl"><dt>Student ID</dt><dd>${esc(me.studentId)}</dd><dt>Assigned email</dt><dd>${esc(me.email)}</dd><dt>Official role</dt><dd>${esc(me.role)}</dd><dt>Joining date</dt><dd>${day(dueMs(me.joined))}</dd><dt>Internship duration</dt><dd>${esc(me.duration || '—')}</dd><dt>Assigned supervisor</dt><dd>${esc(me.supervisor || '—')}</dd><dt>Research team</dt><dd>${esc(me.team || '—')}</dd><dt>Account status</dt><dd>${badge(me.status)}</dd></dl><p class="hint-line">These fields are maintained by the administrator.</p>`), 'two')
  return labPage('My profile', body)
}

async function skillsPage(c) {
  const rows = await c.db.list(K.skill, c.user)
  const body = head('My skills', 'Self-reported levels describe your own assessment. A verified mark means the administrator confirmed the skill.') +
    card('Record a skill', form('lab.skill', select('skill', 'Skill', skills) + select('level', 'Level', skillLevels) + field('note', 'Note (what you have built or studied)', '', 'text', false, 'maxlength="300"'), 'Save skill')) +
    card('My skills', table(['Skill', 'Level', 'Assessment', 'Note', ''], skills.map((s) => { const r = rows.find((x) => x.skill === s); return [esc(s), r ? esc(r.level) : '—', r ? (r.verified ? badge('Verified') + ` <small>${esc(when(r.verifiedAt))}</small>` : badge('Self-reported')) : '<span class="hint-line">Not recorded</span>', r ? esc(r.note || '') : '', r ? form('lab.skillRemove', hidden('skill', s) + hidden('action', 'lab.skillRemove'), 'Remove', 'mini') : ''] }), 'Skills', ''))
  return labPage('My skills', body)
}

async function reviews(c) {
  const db = c.db
  const [tasks, reports, submissions] = await Promise.all([db.list(K.task, c.user), db.list(K.report, c.user), db.list(K.submission, c.user)])
  const items = [
    ...tasks.filter((t) => t.feedback).map((t) => ({ title: 'Task: ' + t.title, href: '/lab/tasks/' + t.id, feedback: t.feedback, at: t.feedbackAt, status: t.status })),
    ...reports.filter((r) => r.feedback).map((r) => ({ title: 'Weekly report ending ' + day(dueMs(r.week)), href: '/lab/reports/' + r.week, feedback: r.feedback, at: r.reviewedAt, status: r.status })),
    ...submissions.filter((s) => s.feedback).map((s) => ({ title: 'Submission: ' + s.title, href: '/lab/submissions/' + s.id, feedback: s.feedback, at: s.reviewedAt, status: s.status })),
  ].sort((a, b) => (b.at || 0) - (a.at || 0))
  return labPage('Reviews', head('Reviews', 'Feedback from your supervisor and the administrator on tasks, weekly reports and submissions.') +
    (items.length ? `<div class="lab-feed">${items.map((i) => `<article class="lab-card"><div class="lab-card-head"><h2>${safe(i.href, i.title)}</h2>${badge(i.status)}</div><blockquote class="lab-quote">${esc(i.feedback)}</blockquote><small>${esc(when(i.at))}</small></article>`).join('')}</div>` : emptyState('No feedback yet', 'Feedback appears here after your work is reviewed.', '', 'history')))
}

async function documents(c) {
  const rows = newest(await c.db.list(K.document, c.user))
  const upload = storageMode === 'unavailable' ? '<p class="hint-line">File upload is not configured on this deployment.</p>' : `<details><summary>Add research evidence</summary><form class="lab-upload-form" data-upload-form="evidence">${field('title', 'Title', '', 'text', true, 'maxlength="160"')}${select('category', 'Category', ['Research evidence', 'Other'], 'Research evidence')}<label>File (PDF, JPEG, PNG or WebP, up to 4 MB)<input class="lab-upload" type="file" name="file" accept=".pdf,image/jpeg,image/png,image/webp" required></label><button type="submit" class="btn">${icon('plus', 17)}Upload document</button><div class="status" role="status" aria-live="polite"></div></form></details>`
  return labPage('Internship documents', head('Internship documents', 'Internship documents, certificates and research evidence shared with you or uploaded by you.') + card('Add a document', upload) +
    card('My documents', table(['Document', 'Category', 'Added', 'Size', ''], rows.map((d) => [safe('/files/' + d.fileId, d.title || d.name) + `<small class="hint-line">${esc(d.name)}</small>`, badge(d.category), day(d.createdAt), Math.round(d.size / 1024) + ' KB', form('lab.fileRemove', hidden('id', d.fileId), 'Remove', 'mini')]), 'Documents', emptyState('No documents yet', 'Documents appear here when the administrator shares them or you upload evidence.', '', 'file-text'))))
}

export async function labRoute(c) {
  const path = c.path
  const { labRole: role } = c
  if (!c.user) return loginPage(c)
  check(role === 'student', 'This area is for research interns.', role ? 403 : 401)
  c.lab = true
  const [, , area, id] = path.split('/')
  switch (area) {
    case 'tasks': return tasks(c, id)
    case 'projects': return projects(c, id)
    case 'reports': return reports(c, id)
    case 'submissions': return submissions(c, id)
    case 'calendar': return calendar(c)
    case 'experiments': return experiments(c)
    case 'ideas': return ideas(c)
    case 'publications': return publications(c)
    case 'datasets': return datasets(c)
    case 'announcements': return announcements(c)
    case 'team': return team(c)
    case 'resources': return resources(c)
    case 'profile': return profile(c)
    case 'skills': return skillsPage(c)
    case 'reviews': return reviews(c)
    case 'documents': return documents(c)
    default: check(false, 'This page could not be found.', 404)
  }
}
export { labAdmin, labSecurity }
