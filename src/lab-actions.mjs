import { cfg, hash, check, ref, notify, write } from './db.mjs'
import {
  kinds, skills, skillLevels, priorities, taskStatuses, reportStatuses, submissionStatuses,
  experimentOutcomes, ideaStatuses, projectStatuses, announcementCategories, weekdays, steps,
  milestoneStatuses, labRole, requireAdmin, owned, studentKey, studentRecord, isAdmin,
  activity, audit, text, oneOf, email, https, repoUrl, date, csv, labSettings, settingsValid,
  weekEnding, dueMs, overdue,
} from './lab-data.mjs'
import { provisionStudent, setStudentStatus, resetStudentPassword, mfaSetup, mfaConfirm } from './lab-auth.mjs'
import { matchingStep } from './totp.mjs'
import { remove as removeObject } from './storage.mjs'

// Every lab operation. Authorization is decided here, on the server, from the
// stored records: students act only on records they own (the row owner), the
// administrator acts on everything, and no request field can change a role.
const go = (path) => ({ ok: true, path })
const saved = (message) => ({ ok: true, message })
const clean = (v, max, label, required = false) => text(v, max, label, required)
const optionalDate = (v, label) => (String(v || '').trim() ? date(v, label) : '')
const list = (v) => String(v || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)

async function ownTask(db, id, user) {
  const task = owned(await db.get(kinds.task, String(id || '')), user)
  check(task.owner === user, 'This task belongs to another student.', 403)
  return task
}
async function memberOf(db, project, student) {
  return project.members?.includes(student) || (await db.get(kinds.member, hash(project.id + '|' + student)))?.project === project.id
}
async function notifyStudent(db, record, subject, body, path = '/dashboard') {
  if (record?.owner) await notify(db, record.owner, 'AI4BD Research Lab · ' + subject, body + '\n\n' + (cfg.site || '') + path)
}
const snapshot = (r, fields) => Object.fromEntries(fields.filter((k) => k in r).map((k) => [k, r[k]]))
const reportFields = ['activities', 'tasksCompleted', 'research', 'experiments', 'results', 'challenges', 'outcomes', 'plan', 'links']
const submissionFields = ['title', 'project', 'repo', 'description', 'methodology', 'results', 'limitations', 'reproducibility']

const student = {
  async profile({ d, db, user, role }) {
    check(role === 'student', 'Only research interns have a lab profile.', 403)
    const key = studentKey(user), current = (await db.get(kinds.profile, key)) || {}
    const next = {
      ...current,
      name: clean(d.name, 110, 'full name', true),
      phone: clean(d.phone, 32, 'phone'),
      institution: clean(d.institution, 180, 'institution'),
      department: clean(d.department, 120, 'academic department'),
      qualification: clean(d.qualification, 120, 'educational qualification'),
      interests: clean(d.interests, 600, 'research interests'),
      biography: clean(d.biography, 2000, 'biography'),
      languages: clean(d.languages, 300, 'programming languages'),
      github: https(d.github, 'GitHub profile link'),
      linkedin: https(d.linkedin, 'LinkedIn link'),
      researchgate: https(d.researchgate, 'ResearchGate link'),
      orcid: clean(d.orcid, 40, 'ORCID'),
      portfolio: https(d.portfolio, 'portfolio link'),
      updatedAt: Date.now(),
    }
    // Administrator-controlled fields are never accepted from a student request.
    for (const field of ['studentId', 'email', 'role', 'joined', 'duration', 'supervisor', 'team', 'status'])
      check(!(field in d), 'That field can only be changed by the administrator.')
    await db.set(kinds.profile, key, next, user)
    return saved('Profile saved.')
  },
  async photoClear({ db, user, role }) {
    check(role === 'student', 'Only research interns have a lab profile.', 403)
    const key = studentKey(user), profile = await db.get(kinds.profile, key)
    if (profile?.photo) {
      const file = await db.get(kinds.file, profile.photo)
      if (file) await removeObject(file.key).catch(() => {})
      await db.del(kinds.file, file.id)
      await db.set(kinds.profile, key, { ...profile, photo: '' }, user)
    }
    return saved('Profile photo removed.')
  },
  async skill({ d, db, user, role }) {
    check(role === 'student', 'Only research interns record skills.', 403)
    const skill = oneOf(d.skill, skills, 'skill'), level = oneOf(d.level, skillLevels, 'level')
    const id = hash(user + '|' + skill), current = await db.get(kinds.skill, id)
    // The verified flag is set only by the administrator action below.
    await db.set(kinds.skill, id, { skill, level, note: clean(d.note, 300, 'note'), selfReported: true,
      ...(current?.verified ? { verified: true, verifiedAt: current.verifiedAt, verifiedBy: current.verifiedBy } : {}) }, user)
    return saved(skill + ' saved as self-reported.')
  },
  async skillRemove({ d, db, user }) {
    const id = hash(user + '|' + String(d.skill || ''))
    await db.del(kinds.skill, id)
    return saved('Skill removed.')
  },
  async taskStart({ d, db, user }) {
    const task = await ownTask(db, d.id, user)
    check(task.status === 'To Do', 'This task was already started.')
    await db.set(kinds.task, task.id, { ...task, status: 'In Progress', history: [...(task.history || []), { status: 'In Progress', by: user, at: Date.now() }] }, user)
    await activity(db, user, 'Started task "' + task.title + '"', '/lab/tasks/' + task.id)
    return saved('Task started.')
  },
  async taskProgress({ d, db, user }) {
    const task = await ownTask(db, d.id, user), progress = Number(d.progress)
    check(Number.isInteger(progress) && progress >= 0 && progress <= 100, 'Progress is a whole number from 0 to 100.')
    check(['To Do', 'In Progress'].includes(task.status), 'Progress can be updated while the task is in progress.')
    await db.set(kinds.task, task.id, { ...task, progress, status: 'In Progress' }, user)
    return saved('Progress saved.')
  },
  async taskSubmit({ d, db, user }) {
    const task = await ownTask(db, d.id, user)
    check(task.status === 'In Progress', 'Start the task before submitting it.')
    const repo = repoUrl(d.repo)
    await db.set(kinds.task, task.id, { ...task, status: 'Submitted', repo, progress: 100, submittedAt: Date.now(),
      history: [...(task.history || []), { status: 'Submitted', by: user, at: Date.now(), note: clean(d.note, 500, 'note') }] }, user)
    await activity(db, user, 'Submitted task "' + task.title + '" for review', '/lab/tasks/' + task.id)
    return saved('Task submitted for review.')
  },
  async report({ d, db, user, role }) {
    check(role === 'student', 'Only research interns submit weekly reports.', 403)
    const settings = await labSettings(db), week = date(d.week, 'reporting week')
    check(week <= weekEnding(Date.now(), settings.reportDay), 'The reporting week is in the future.')
    const id = hash(user + '|' + week), current = await db.get(kinds.report, id)
    check(!current || ['Draft', 'Revision requested'].includes(current.status), 'This report has already been submitted. Wait for the review.', 409)
    const submit = d.mode === 'submit'
    const fields = {
      activities: clean(d.activities, 3000, 'completed activities', submit), tasksCompleted: clean(d.tasksCompleted, 1000, 'tasks completed', submit),
      research: clean(d.research, 3000, 'research conducted', submit), experiments: clean(d.experiments, 3000, 'experiments'),
      results: clean(d.results, 3000, 'results and evidence'), challenges: clean(d.challenges, 2000, 'challenges'),
      outcomes: clean(d.outcomes, 2000, 'learning outcomes', submit), plan: clean(d.plan, 2000, 'next week\'s plan', submit), links: clean(d.links, 800, 'links'),
    }
    for (const value of list(fields.links)) https(value, 'link')
    const record = {
      ...current, ...fields, week, student: user, status: submit ? 'Submitted' : current?.status === 'Revision requested' ? 'Revision requested' : 'Draft',
      updatedAt: Date.now(), ...(submit ? { submittedAt: Date.now() } : {}),
      history: submit ? [...(current?.history || []), { status: 'Submitted', by: user, at: Date.now(), ...fields }] : current?.history || [],
    }
    await db.set(kinds.report, id, record, user)
    if (submit) {
      await activity(db, user, 'Submitted the weekly report for the week ending ' + week, '/lab/reports/' + week)
      return go('/lab/reports/' + week + '?submitted=1')
    }
    return saved('Draft saved.')
  },
  async submission({ d, db, user, role }) {
    check(role === 'student', 'Only research interns submit work.', 403)
    const fields = {
      title: clean(d.title, 160, 'title', true), project: clean(d.project, 40, 'project'), repo: repoUrl(d.repo),
      description: clean(d.description, 3000, 'description', true), methodology: clean(d.methodology, 3000, 'methodology', true),
      results: clean(d.results, 3000, 'results', true), limitations: clean(d.limitations, 2000, 'limitations'),
      reproducibility: clean(d.reproducibility, 2000, 'reproducibility instructions'),
    }
    if (fields.project) check(await db.get(kinds.project, fields.project), 'Project not found.', 404)
    const current = d.id ? owned(await db.get(kinds.submission, String(d.id)), user) : null
    check(!d.id || current, 'Submission not found.', 404)
    check(!current || ['Pending', 'Revision requested'].includes(current.status), 'This submission is under review.', 409)
    if (!current) {
      const id = ref('SUB')
      await db.set(kinds.submission, id, { ...fields, id, student: user, status: 'Pending', createdAt: Date.now(), updatedAt: Date.now(), versions: [] }, user)
      await activity(db, user, 'Submitted "' + fields.title + '"', '/lab/submissions/' + id)
      return go('/lab/submissions/' + id)
    }
    // Earlier versions and the review history are preserved with every revision.
    const versions = [...(current.versions || []), { at: Date.now(), status: current.status, feedback: current.feedback || '', ...snapshot(current, submissionFields) }]
    await db.set(kinds.submission, current.id, { ...current, ...fields, status: 'Pending', feedback: '', updatedAt: Date.now(), versions }, user)
    return go('/lab/submissions/' + current.id)
  },
  async experiment({ d, db, user, role }) {
    check(role === 'student', 'Only research interns record experiments.', 403)
    const fields = {
      title: clean(d.title, 160, 'title', true), project: clean(d.project, 40, 'project'), hypothesis: clean(d.hypothesis, 2000, 'hypothesis', true),
      method: clean(d.method, 3000, 'method', true), dataset: clean(d.dataset, 500, 'dataset'), results: clean(d.results, 3000, 'results', true),
      outcome: oneOf(d.outcome, experimentOutcomes, 'outcome'), evidence: https(d.evidence, 'evidence link'), limitations: clean(d.limitations, 2000, 'limitations'),
      date: date(d.date, 'experiment'), updatedAt: Date.now(),
    }
    if (fields.project) check(await db.get(kinds.project, fields.project), 'Project not found.', 404)
    const current = d.id ? owned(await db.get(kinds.experiment, String(d.id)), user) : null
    check(!d.id || current, 'Experiment not found.', 404)
    const id = current?.id || ref('EXP')
    await db.set(kinds.experiment, id, { ...(current || {}), ...fields, student: user, createdAt: current?.createdAt || Date.now() }, user)
    return current ? saved('Experiment updated.') : go('/lab/experiments/' + id)
  },
  async idea({ d, db, user, role }) {
    check(role === 'student', 'Only research interns propose research ideas.', 403)
    const fields = { title: clean(d.title, 160, 'title', true), summary: clean(d.summary, 2000, 'summary', true), problem: clean(d.problem, 2000, 'problem'), approach: clean(d.approach, 2000, 'approach'), updatedAt: Date.now() }
    const current = d.id ? owned(await db.get(kinds.idea, String(d.id)), user) : null
    check(!d.id || current, 'Idea not found.', 404)
    const id = current?.id || ref('IDEA')
    await db.set(kinds.idea, id, { ...(current || {}), ...fields, student: user, status: current?.status || 'Idea', createdAt: current?.createdAt || Date.now() }, user)
    return saved(current ? 'Idea updated.' : 'Idea recorded.')
  },
  // Milestones of the research-to-product workflow. Students record progress and
  // evidence for their assigned projects; completion is confirmed by the administrator.
  async milestone({ d, db, user, role }) {
    check(role === 'student', 'Only assigned interns update project milestones.', 403)
    const project = await db.get(kinds.project, String(d.project || ''))
    check(project && (await memberOf(db, project, user)), 'Project not found.', 404)
    const step = Number(d.step), [definition] = steps.filter((s, i) => i === step)
    check(definition, 'Unknown milestone.')
    const status = oneOf(d.status, milestoneStatuses.slice(0, 3), 'milestone status')
    const milestones = [...(project.milestones || [])]
    milestones[step] = { key: definition[0], status, evidence: https(d.evidence, 'evidence link'), notes: clean(d.notes, 3000, 'notes'),
      limitations: clean(d.limitations, 2000, 'limitations'), updated: Date.now(), updatedBy: user, reviewNote: milestones[step]?.reviewNote || '' }
    await db.set(kinds.project, project.id, { ...project, milestones })
    await activity(db, user, 'Updated "' + definition[1] + '" on ' + project.title, '/lab/projects/' + project.id)
    return saved('Milestone saved.')
  },
  async fileRemove({ d, db, user }) {
    const file = owned(await db.get(kinds.file, String(d.id || '')), user)
    check(file.owner === user, 'Only your own files can be removed.', 403)
    // Internship documents and certificates issued by the administrator stay on the student's record.
    check(file.purpose !== 'document' || !isAdmin(file.uploadedBy), 'Documents issued by the administrator cannot be removed by students.', 403)
    await removeObject(file.key).catch(() => {})
    await db.del(kinds.file, file.id)
    const key = studentKey(user), profile = await db.get(kinds.profile, key)
    if (profile?.photo === file.id) await db.set(kinds.profile, key, { ...profile, photo: '' }, user)
    if (file.purpose === 'document') await db.del(kinds.document, file.id)
    return saved('File removed.')
  },
}

const admin = {
  async student({ d, db, user }) {
    const result = await provisionStudent(db, d, user)
    return { ok: true, message: 'Account created. Issue the temporary password to the student privately; it is shown once.', credentials: result }
  },
  async studentUpdate({ d, db, user }) {
    const address = email(d.email), record = await studentRecord(db, address)
    check(record, 'Student not found.', 404)
    const studentId = text(d.studentId, 25, 'Student ID').toUpperCase()
    check(/^[A-Z0-9][A-Z0-9-]{2,24}$/.test(studentId), 'Student ID: 3–25 capital letters, digits or dashes.')
    const taken = await db.get(kinds.studentId, studentId)
    check(!taken || taken.email === address, 'Student ID ' + studentId + ' is already assigned.', 409)
    const next = { ...record, studentId, name: text(d.name, 110, 'full name'), team: text(d.team, 80, 'team', false), supervisor: text(d.supervisor, 110, 'supervisor', false),
      duration: text(d.duration, 60, 'internship duration', false), joined: date(d.joined, 'joining') }
    await db.set(kinds.student, record.id, next, address)
    if (studentId !== record.studentId) {
      await db.del(kinds.studentId, record.studentId)
      await db.set(kinds.studentId, studentId, { email: address }, address)
    }
    await audit(db, user, 'Student record updated', studentId)
    return saved('Student record saved.')
  },
  async studentStatus({ d, db, user }) {
    const record = await studentRecord(db, d.email)
    check(record, 'Student not found.', 404)
    await setStudentStatus(db, record, String(d.status), user)
    return saved('Account is now ' + String(d.status).toLowerCase() + '.')
  },
  async passwordReset({ d, db, user }) {
    const address = email(d.email)
    check(address !== cfg.admin, 'The administrator password is changed from Account → Security, or recovered with the provisioning procedure.')
    const record = await studentRecord(db, address)
    check(record, 'Student not found.', 404)
    const password = await resetStudentPassword(db, record, user)
    return { ok: true, message: 'A new temporary password was issued. The student must change it at the next sign-in.', credentials: { address, password } }
  },
  async import({ d, db, user }) {
    const rows = csv(d.csv, 60), created = [], errors = []
    for (const { line, record } of rows) {
      try {
        const result = await provisionStudent(db, { ...record, studentId: record.studentid }, user)
        created.push({ line, email: result.address, studentId: result.studentId, password: result.password })
      } catch (error) {
        errors.push({ line, message: error.message })
      }
    }
    await audit(db, user, 'CSV import', created.length + ' created', errors.length + ' rejected')
    return { ok: true, message: created.length + ' account(s) created, ' + errors.length + ' rejected. Temporary passwords are shown once.', created, errors }
  },
  async project({ d, db, user }) {
    const id = d.id ? String(d.id) : ref('PRJ'), current = d.id ? await db.get(kinds.project, id) : null
    check(!d.id || current, 'Project not found.', 404)
    const start = optionalDate(d.start, 'start'), deadline = optionalDate(d.deadline, 'deadline')
    check(!start || !deadline || start <= deadline, 'The deadline must be on or after the start date.')
    const fields = {
      title: text(d.title, 160, 'title'), problem: text(d.problem, 3000, 'research problem'), objectives: text(d.objectives, 3000, 'objectives'),
      description: text(d.description, 4000, 'description'), supervisor: text(d.supervisor, 110, 'supervisor'), start, deadline,
      repo: repoUrl(d.repo, false), methodology: text(d.methodology, 3000, 'methodology'), deliverables: text(d.deliverables, 3000, 'expected deliverables'),
      status: oneOf(d.status || 'Planned', projectStatuses, 'status'), updatedAt: Date.now(),
    }
    const record = { ...(current || {}), ...fields, id, createdAt: current?.createdAt || Date.now(), createdBy: current?.createdBy || user,
      milestones: current?.milestones || steps.map(([key]) => ({ key, status: 'Not started', evidence: '', notes: '', limitations: '', updated: 0 })) }
    await db.set(kinds.project, id, record)
    await audit(db, user, current ? 'Project updated' : 'Project created', id, fields.title)
    return current ? saved('Project saved.') : { ...saved('Project created.'), id, path: '/admin?tab=projects&id=' + id }
  },
  async projectMembers({ d, db, user }) {
    const project = await db.get(kinds.project, String(d.id || ''))
    check(project, 'Project not found.', 404)
    const members = new Set(project.members || [])
    for (const address of list(d.remove)) {
      const key = hash(project.id + '|' + address)
      await db.del(kinds.member, key)
      members.delete(address)
    }
    for (const address of list(d.add)) {
      const record = await studentRecord(db, address)
      check(record, 'No student account for ' + address + '.', 404)
      const key = hash(project.id + '|' + address)
      await db.set(kinds.member, key, { project: project.id }, address)
      members.add(address)
      await notifyStudent(db, { owner: address }, 'Project assignment', 'You were assigned to the project "' + project.title + '".', '/lab/projects/' + project.id)
      await activity(db, address, 'Assigned to project "' + project.title + '"', '/lab/projects/' + project.id)
    }
    await db.set(kinds.project, project.id, { ...project, members: [...members], updatedAt: Date.now() })
    await audit(db, user, 'Project membership updated', project.id, members.size + ' member(s)')
    return saved('Project membership saved.')
  },
  async milestoneReview({ d, db, user }) {
    const project = await db.get(kinds.project, String(d.id || ''))
    check(project, 'Project not found.', 404)
    const step = Number(d.step)
    check(Number.isInteger(step) && steps[step], 'Unknown milestone.')
    const decision = oneOf(d.decision, ['Completed', 'In progress'], 'decision')
    const milestones = [...project.milestones]
    milestones[step] = { ...(milestones[step] || { key: steps[step][0] }), status: decision, reviewNote: text(d.note, 1000, 'note', false), reviewedAt: Date.now(), reviewedBy: user }
    await db.set(kinds.project, project.id, { ...project, milestones })
    await audit(db, user, 'Milestone ' + decision.toLowerCase(), project.id, steps[step][0])
    return saved('Milestone marked ' + decision.toLowerCase() + '.')
  },
  async task({ d, db, user }) {
    const address = email(d.student), record = await studentRecord(db, address)
    check(record, 'Student not found.', 404)
    check(record.status === 'Active', 'This student account is not active.')
    const id = d.id ? String(d.id) : ref('TSK'), current = d.id ? await db.get(kinds.task, id) : null
    check(!d.id || current, 'Task not found.', 404)
    const start = optionalDate(d.start, 'start'), deadline = date(d.deadline, 'deadline')
    check(!start || start <= deadline, 'The deadline must be on or after the start date.')
    const project = String(d.project || '')
    check(!project || await db.get(kinds.project, project), 'Project not found.', 404)
    const fields = { title: text(d.title, 160, 'title'), description: text(d.description, 3000, 'description'), priority: oneOf(d.priority || 'Medium', priorities, 'priority'),
      start, deadline, deliverables: text(d.deliverables, 2000, 'deliverables'), project }
    await db.set(kinds.task, id, { ...(current || {}), ...fields, id, student: address, status: current?.status || 'To Do', progress: current?.progress || 0, createdAt: current?.createdAt || Date.now(), history: current?.history || [] }, address)
    if (!current) {
      await notifyStudent(db, { owner: address }, 'New task assigned', '"' + fields.title + '" is due ' + deadline + '.', '/lab/tasks/' + id)
      await activity(db, address, 'Task "' + fields.title + '" assigned', '/lab/tasks/' + id)
    }
    await audit(db, user, current ? 'Task updated' : 'Task assigned', id, record.studentId)
    return saved(current ? 'Task saved.' : 'Task assigned.')
  },
  async taskReview({ d, db, user }) {
    const task = await db.get(kinds.task, String(d.id || ''))
    check(task, 'Task not found.', 404)
    const status = oneOf(d.status, ['Under Review', 'In Progress', 'Completed'], 'review status')
    check(['Submitted', 'Under Review', 'In Progress'].includes(task.status), 'This task cannot be reviewed in its current state.')
    const feedback = text(d.feedback, 3000, 'feedback', false)
    check(status !== 'In Progress' || feedback, 'Explain what needs revision.')
    await db.set(kinds.task, task.id, { ...task, status, feedback, feedbackAt: Date.now(), feedbackBy: user, history: [...(task.history || []), { status, by: user, at: Date.now(), note: feedback }] }, task.owner)
    const label = { 'Under Review': 'is under review', 'In Progress': 'needs revision', Completed: 'was approved as completed' }[status]
    await notifyStudent(db, task, 'Task ' + label, '"' + task.title + '" ' + label + '.' + (feedback ? '\n\nFeedback: ' + feedback : ''), '/lab/tasks/' + task.id)
    await activity(db, task.owner, 'Task "' + task.title + '" ' + label, '/lab/tasks/' + task.id)
    await audit(db, user, 'Task ' + status.toLowerCase(), task.id)
    return saved('Review saved.')
  },
  async reportReview({ d, db, user }) {
    const report = await db.get(kinds.report, String(d.id || ''))
    check(report, 'Report not found.', 404)
    check(report.status === 'Submitted', 'This report is not awaiting review.')
    const status = oneOf(d.status, ['Approved', 'Revision requested'], 'review status'), feedback = text(d.feedback, 3000, 'feedback', false)
    check(status !== 'Revision requested' || feedback, 'Explain what needs revision.')
    await db.set(kinds.report, report.id, { ...report, status, feedback, reviewedAt: Date.now(), reviewedBy: user, history: [...(report.history || []), { status, by: user, at: Date.now(), note: feedback }] }, report.owner)
    await notifyStudent(db, report, 'Weekly report ' + status.toLowerCase(), 'Your report for the week ending ' + report.week + ' was ' + status.toLowerCase() + '.' + (feedback ? '\n\nFeedback: ' + feedback : ''), '/lab/reports/' + report.week)
    await activity(db, report.owner, 'Weekly report (' + report.week + ') ' + status.toLowerCase(), '/lab/reports/' + report.week)
    await audit(db, user, 'Weekly report ' + status.toLowerCase(), report.week, report.owner)
    return saved('Review saved.')
  },
  async submissionReview({ d, db, user }) {
    const submission = await db.get(kinds.submission, String(d.id || ''))
    check(submission, 'Submission not found.', 404)
    check(['Pending', 'Under review', 'Revision requested'].includes(submission.status), 'This submission was already accepted.')
    const status = oneOf(d.status, submissionStatuses.slice(1), 'review status'), feedback = text(d.feedback, 3000, 'feedback', false)
    check(status !== 'Revision requested' || feedback, 'Explain what needs revision.')
    await db.set(kinds.submission, submission.id, { ...submission, status, feedback, reviewedAt: Date.now(), reviewedBy: user }, submission.owner)
    await notifyStudent(db, submission, 'Submission ' + status.toLowerCase(), '"' + submission.title + '" is ' + status.toLowerCase() + '.' + (feedback ? '\n\nFeedback: ' + feedback : ''), '/lab/submissions/' + submission.id)
    await activity(db, submission.owner, 'Submission "' + submission.title + '" ' + status.toLowerCase(), '/lab/submissions/' + submission.id)
    await audit(db, user, 'Submission ' + status.toLowerCase(), submission.id)
    return saved('Review saved.')
  },
  async ideaStatus({ d, db, user }) {
    const idea = await db.get(kinds.idea, String(d.id || ''))
    check(idea, 'Idea not found.', 404)
    const status = oneOf(d.status, ideaStatuses, 'status')
    await db.set(kinds.idea, idea.id, { ...idea, status, statusBy: user, statusAt: Date.now() }, idea.owner)
    await audit(db, user, 'Research idea ' + status.toLowerCase(), idea.id)
    return saved('Idea status saved.')
  },
  async skillVerify({ d, db, user }) {
    const address = email(d.email), record = await studentRecord(db, address)
    check(record, 'Student not found.', 404)
    const skill = oneOf(d.skill, skills, 'skill'), id = hash(address + '|' + skill), current = await db.get(kinds.skill, id)
    check(current, 'The student has not recorded this skill.', 404)
    if (d.verified === 'yes') await db.set(kinds.skill, id, { ...current, verified: true, verifiedAt: Date.now(), verifiedBy: user }, address)
    else { const { verified, verifiedAt, verifiedBy, ...rest } = current; await db.set(kinds.skill, id, rest, address) }
    await audit(db, user, d.verified === 'yes' ? 'Skill verified' : 'Skill verification removed', record.studentId, skill)
    return saved(d.verified === 'yes' ? skill + ' marked as verified.' : 'Verification removed.')
  },
  async settings({ d, db, user }) {
    const next = { reportDay: Number(d.reportDay), reportTime: text(d.reportTime, 5, 'report deadline time') }
    check(settingsValid(next), 'Select the weekday and a time such as 23:59.')
    await db.set('labSettings', 'lab', next)
    await audit(db, user, 'Weekly report deadline changed', 'lab', weekdays[next.reportDay] + ' ' + next.reportTime)
    return saved('Report deadline saved: ' + weekdays[next.reportDay] + ' ' + next.reportTime + ' Dhaka time.')
  },
  async mfaSetup({ db, user }) {
    const account = await db.get('account', hash(user))
    const result = await mfaSetup(db, user, account || {})
    return { ok: true, message: 'Add the secret to your authenticator app, then confirm with a code.', ...result }
  },
  async mfaConfirm({ d, db, user, session }) {
    const account = await db.get('account', hash(user))
    const codes = await mfaConfirm(db, user, session, account || {}, String(d.code || ''), matchingStep)
    return { ok: true, recoveryCodes: codes, message: 'Multi-factor authentication is active. Keep the recovery codes below in a safe place; they are shown once.' }
  },
  // Administrative content: publications, datasets, resources, announcements, meetings, teams.
  async publication({ d, db, user }) { return content(db, d, user, kinds.publication, 'PUB', { title: ['title', 200, true], authors: ['authors', 400, true], venue: ['venue', 200, true], year: ['year', 4, true], type: ['type', 60, true] }, { url: https(d.url, 'link'), doi: text(d.doi, 120, 'DOI', false), tags: text(d.tags, 200, 'tags', false) }) },
  async dataset({ d, db, user }) { return content(db, d, user, kinds.dataset, 'DAT', { title: ['title', 200, true], description: ['description', 2000, true], category: ['category', 80, true] }, { url: https(d.url), access: text(d.access, 400, 'access notes', false) }) },
  async resource({ d, db, user }) { return content(db, d, user, kinds.resource, 'RES', { title: ['title', 200, true], description: ['description', 2000, true], category: ['category', 80, true] }, { url: https(d.url) }) },
  async announcement({ d, db, user }) {
    const id = d.id ? String(d.id) : ref('ANN'), current = d.id ? await db.get(kinds.announcement, id) : null
    check(!d.id || current, 'Announcement not found.', 404)
    const record = { id, title: text(d.title, 200, 'title'), body: text(d.body, 4000, 'text'), category: oneOf(d.category, announcementCategories, 'category'),
      audience: text(d.audience, 80, 'audience', false), pinned: d.pinned === 'yes', published: d.published === 'yes', createdAt: current?.createdAt || Date.now(), updatedAt: Date.now(), createdBy: user }
    check(!record.audience || await db.get(kinds.team, record.audience), 'Team not found.', 404)
    await db.set(kinds.announcement, id, record)
    if (record.published && !current?.published) for (const student of await db.list(kinds.student)) {
      if (student.status !== 'Active' || (record.audience && student.team !== record.audience)) continue
      await notifyStudent(db, student, 'Announcement: ' + record.title, record.body, '/lab/announcements')
      await activity(db, student.owner, 'Announcement: ' + record.title, '/lab/announcements')
    }
    await audit(db, user, current ? 'Announcement updated' : 'Announcement published', id, record.title)
    return saved('Announcement saved.')
  },
  async meeting({ d, db, user }) {
    const id = d.id ? String(d.id) : ref('MTG'), current = d.id ? await db.get(kinds.meeting, id) : null
    check(!d.id || current, 'Meeting not found.', 404)
    const startsAt = Date.parse(String(d.startsAt || ''))
    check(Number.isFinite(startsAt), 'Check the meeting date and time.')
    const duration = Number(d.duration)
    check(Number.isInteger(duration) && duration >= 5 && duration <= 480, 'Duration is 5 to 480 minutes.')
    const record = { id, title: text(d.title, 200, 'title'), startsAt, duration, location: https(d.location, 'meeting link'), agenda: text(d.agenda, 3000, 'agenda', false),
      audience: text(d.audience, 80, 'audience', false), createdAt: current?.createdAt || Date.now(), createdBy: user }
    check(!record.audience || await db.get(kinds.team, record.audience), 'Team not found.', 404)
    await db.set(kinds.meeting, id, record)
    if (!current) for (const student of await db.list(kinds.student)) {
      if (student.status !== 'Active' || (record.audience && student.team !== record.audience)) continue
      await notifyStudent(db, student, 'Meeting scheduled: ' + record.title, record.title + ' on ' + new Date(startsAt).toISOString() + ' (stored in UTC; shown in Dhaka time in the calendar).', '/lab/calendar')
      await activity(db, student.owner, 'Meeting scheduled: ' + record.title, '/lab/calendar')
    }
    await audit(db, user, current ? 'Meeting updated' : 'Meeting scheduled', id, record.title)
    return saved('Meeting saved.')
  },
  async team({ d, db, user }) {
    const id = d.id ? String(d.id) : ref('TEAM'), current = d.id ? await db.get(kinds.team, id) : null
    check(!d.id || current, 'Team not found.', 404)
    const name = text(d.name, 80, 'team name')
    check(!(await db.list(kinds.team)).some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== id), 'A team with this name already exists.', 409)
    await db.set(kinds.team, id, { id, name, lead: text(d.lead, 110, 'team lead', false), description: text(d.description, 2000, 'description', false), createdAt: current?.createdAt || Date.now() })
    // Members keep their team when it is renamed.
    if (current && current.name !== name)
      for (const member of await db.list(kinds.student))
        if (member.team === current.name) await db.set(kinds.student, member.id, { ...member, team: name }, member.owner)
    await audit(db, user, current ? 'Team updated' : 'Team created', id, name)
    return saved('Team saved.')
  },
  async remove({ d, db, user }) {
    const allowed = { publication: kinds.publication, dataset: kinds.dataset, resource: kinds.resource, announcement: kinds.announcement, meeting: kinds.meeting, team: kinds.team }
    check(d.type in allowed, 'This record type cannot be removed here.')
    const kind = allowed[d.type], id = String(d.id || ''), record = await db.get(kind, id)
    check(record, 'Record not found.', 404)
    if (kind === kinds.team) check(!(await db.list(kinds.student)).some((s) => s.team === record.name), 'Reassign the members of this team first.', 409)
    await db.del(kind, id)
    await audit(db, user, 'Record removed', id, d.type)
    return saved('Record removed.')
  },
}
async function content(db, d, user, kind, prefix, required, optional) {
  const id = d.id ? String(d.id) : ref(prefix), current = d.id ? await db.get(kind, id) : null
  check(!d.id || current, 'Record not found.', 404)
  const record = { id, ...Object.fromEntries(Object.entries(required).map(([k, [field, max, need]]) => [k, text(d[field], max, k.replace(/[A-Z]/g, ' $&').toLowerCase(), need)])),
    ...optional, createdAt: current?.createdAt || Date.now(), createdBy: user }
  if (kind === kinds.publication) check(/^\d{4}$/.test(record.year), 'Year: four digits.')
  await db.set(kind, id, record)
  await audit(db, user, current ? kind + ' updated' : kind + ' created', id, record.title)
  return saved('Record saved.')
}

export async function labAction(d, ctx) {
  const name = d.action.slice(4)
  const handler = student[name] || admin[name]
  check(handler, 'Unknown action.', 404)
  if (['mfaSetup', 'mfaConfirm'].includes(name)) {
    // Allowed while the administrator's session is restricted to enrolment.
    await requireAdmin(ctx.db, ctx.user)
    return write((db) => handler({ d, db, user: ctx.user, session: ctx.session }))
  }
  return write(async (db) => {
    const role = await labRole(db, ctx.user)
    check(role, 'Sign in as an active research intern or administrator.', 401)
    if (admin[name] && !student[name]) check(role === 'admin', 'Administrator access required.', 403)
    return handler({ d, db, user: ctx.user, role, session: ctx.session })
  })
}
