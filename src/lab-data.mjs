import { cfg, hash, check, token } from './db.mjs'

// Data model and shared rules of the private research lab. Every record lives in
// the existing record store (ai4bd_records). Records that belong to one student
// carry that student's address as the row owner, so the indexed owner-scoped
// reads are also the authorisation boundary: a student's lists are always
// `db.list(kind, student)` and never a filtered global list.
export const kinds = {
  student: 'labStudent', // id hash(email), owner student — administrator-controlled
  studentId: 'labStudentId', // id studentId — unique through the primary key
  profile: 'labProfile', // id hash(email), owner student — student-editable
  skill: 'labSkill', // id hash(email|skill), owner student
  project: 'labProject', // owner '' — created by the administrator
  member: 'labMember', // id hash(project|email), owner student — project assignment
  task: 'labTask', // owner student
  report: 'labReport', // id hash(email|week), owner student
  submission: 'labSubmission', // owner student
  experiment: 'labExperiment', // owner student
  idea: 'labIdea', // owner student
  publication: 'labPublication',
  dataset: 'labDataset',
  resource: 'labResource',
  announcement: 'labAnnouncement',
  meeting: 'labMeeting',
  team: 'labTeam',
  document: 'labDocument', // owner student
  file: 'labFile', // owner uploader
  activity: 'labActivity', // owner student
  reminder: 'labReminder', // id hash(email|week) — one overdue notice per report
  audit: 'labAudit', // owner actor
}
export const roleStudent = 'Student Research Intern'
export const statuses = { student: ['Active', 'Suspended', 'Archived'] }
export const skills = [
  'Python', 'Machine Learning', 'Deep Learning', 'Natural Language Processing', 'Computer Vision',
  'Data Science', 'Research Methodology', 'Academic Writing', 'Software Engineering', 'Git and GitHub',
  'AI Safety and Security', 'Model Evaluation',
]
export const skillLevels = ['Learning', 'Working', 'Advanced']
export const priorities = ['Low', 'Medium', 'High']
export const taskStatuses = ['To Do', 'In Progress', 'Submitted', 'Under Review', 'Completed']
export const reportStatuses = ['Draft', 'Submitted', 'Approved', 'Revision requested']
export const submissionStatuses = ['Pending', 'Under review', 'Accepted', 'Revision requested']
export const experimentOutcomes = ['Positive', 'Negative', 'Inconclusive']
export const ideaStatuses = ['Idea', 'Under discussion', 'Adopted', 'Archived']
export const projectStatuses = ['Planned', 'Active', 'Completed', 'Archived']
export const announcementCategories = ['Research', 'Meetings', 'Deadlines', 'Internship updates', 'Learning opportunities', 'Instructions']
export const documentCategories = ['Internship document', 'Certificate', 'Research evidence', 'Other']
export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
// The research-to-product workflow: ten structured milestones for every project.
export const steps = [
  ['problem', 'Define the problem', 'Research question, scope, users and success criteria.'],
  ['literature', 'Literature review', 'Prior work, references and the gap the project addresses.'],
  ['baseline', 'Establish a baseline', 'Existing method or simple model the work is compared against.'],
  ['hypothesis', 'Formulate the hypothesis', 'A falsifiable statement and the metrics that decide it.'],
  ['experiments', 'Run reproducible experiments', 'Code, data versions, parameters and seeds so others can repeat the runs.'],
  ['results', 'Evaluate the results', 'Measure against the baseline and the hypothesis; report negative results honestly.'],
  ['prototype', 'Build the prototype', 'The smallest working implementation of the idea.'],
  ['testing', 'Test the functionality', 'Functional tests, edge cases and failure behaviour.'],
  ['documentation', 'Write the documentation', 'Methods, limitations, usage instructions and results.'],
  ['feedback', 'Collect feedback and improve', 'User or supervisor feedback and the next iteration.'],
]
export const milestoneStatuses = ['Not started', 'In progress', 'Ready for review', 'Completed']
export const pageSize = 25
export const timeZone = 'Asia/Dhaka'

// ---- identities and roles ---------------------------------------------------
export const isAdmin = (user) => Boolean(user) && user === cfg.admin
export const normal = (value) => String(value ?? '').trim().toLowerCase()
export const emailPattern = /^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/
export const studentKey = (email) => hash(normal(email))
export async function studentRecord(db, email) {
  return email ? db.get(kinds.student, studentKey(email)) : null
}
// The role is read from storage on every request; nothing in the request can set it.
export async function labRole(db, user) {
  if (isAdmin(user)) return 'admin'
  return (await studentRecord(db, user))?.status === 'Active' ? 'student' : ''
}
export async function requireAdmin(db, user) {
  check(await labRole(db, user) === 'admin', 'Administrator access required.', 403)
}
export async function requireStudent(db, user) {
  const role = await labRole(db, user)
  check(role === 'student', role ? 'This area is for research interns.' : 'Sign in as a research intern.', role ? 403 : 401)
}
// A record that belongs to a student is readable by that student and the administrator only.
export function owned(record, user, student = record?.owner) {
  check(record && (record.owner === user || isAdmin(user)), 'Record not found.', 404)
  return record
}
export async function ownedGet(db, kind, id, user) {
  return owned(await db.get(kind, id), user)
}

// ---- time -------------------------------------------------------------------
// Calendar date in Dhaka for an instant, as YYYY-MM-DD.
export function dhakaDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
}
export const dateMs = (date) => Date.parse(date + 'T00:00:00Z')
export const shiftDays = (date, days) => new Date(dateMs(date) + days * 86400000).toISOString().slice(0, 10)
export const weekday = (date) => new Date(dateMs(date)).getUTCDay()
// The reporting week ends on the configured weekday (0 = Sunday). A report
// written on the due date itself belongs to the week ending that day.
export function weekEnding(ms, dueDay = 0) {
  const date = dhakaDate(ms)
  return shiftDays(date, (dueDay - weekday(date) + 7) % 7)
}
export const weekStart = (week) => shiftDays(week, -6)
// Deadline instant for a week: the due time on the due date in Dhaka (no daylight saving).
export function dueMs(week, time = '23:59') {
  return Date.parse(week + 'T' + time + ':00+06:00')
}
export function validTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')
}
export const fmt = (ms, style = 'medium') =>
  new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: style, ...(style === 'short' ? {} : { timeStyle: 'short' }) }).format(new Date(ms)) + ' Dhaka'
export const overdue = (ms, now = Date.now()) => ms < now

// ---- settings ---------------------------------------------------------------
const defaultSettings = { reportDay: 0, reportTime: '23:59' }
export async function labSettings(db) {
  const stored = await db.get('labSettings', 'lab')
  return stored ? { ...defaultSettings, ...stored } : { ...defaultSettings }
}
export const settingsValid = (s) =>
  Number.isInteger(s.reportDay) && s.reportDay >= 0 && s.reportDay <= 6 && validTime(s.reportTime)

// ---- activity and audit -----------------------------------------------------
// Inside a write transaction. Activity is what the student sees; the audit is the
// administrator's record of administrative operations. Neither stores secrets.
export async function activity(db, student, text, href = '') {
  await db.set(kinds.activity, token(10), { text, href, at: Date.now() }, student)
}
export async function audit(db, actor, event, target = '', detail = '') {
  check(isAdmin(actor), 'Administrator access required.', 403)
  await db.set(kinds.audit, token(10), { event, target, detail, at: Date.now() }, actor)
}

// ---- pagination -------------------------------------------------------------
export function paginate(total, params) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const requested = Number(params.get('page')) || 1
  const page = Math.min(pages, Math.max(1, Number.isInteger(requested) ? requested : 1))
  return { page, pages, offset: (page - 1) * pageSize, total }
}
export function pager(info, base) {
  if (info.pages <= 1) return ''
  const href = (p) => base + (base.includes('?') ? '&' : '?') + 'page=' + p
  return '<nav class="lab-pager" aria-label="Pages">' +
    (info.page > 1 ? `<a href="${href(info.page - 1)}" rel="prev">Previous</a>` : '<span>Previous</span>') +
    `<span>Page ${info.page} of ${info.pages}</span>` +
    (info.page < info.pages ? `<a href="${href(info.page + 1)}" rel="next">Next</a>` : '<span>Next</span>') + '</nav>'
}

// ---- validation -------------------------------------------------------------
export const text = (value, max, label, required = true) => {
  const v = typeof value === 'string' ? value.trim() : ''
  check((v || !required) && v.length <= max, `Check the ${label} field (maximum ${max} characters).`)
  return v
}
export const oneOf = (value, options, label) => {
  check(options.includes(value), `Select a valid ${label}.`)
  return value
}
export const email = (value) => {
  const v = normal(value)
  check(emailPattern.test(v) && v.length <= 254, 'Enter a valid email address.')
  return v
}
export const https = (value, label = 'link') => {
  if (!value || !String(value).trim()) return ''
  const v = String(value).trim()
  let u
  try { u = new URL(v) } catch { check(false, `Use a complete HTTPS ${label}.`) }
  check(u.protocol === 'https:' && !u.username && !u.password && v.length <= 800, `Use an HTTPS ${label} without credentials.`)
  return u.href
}
// GitHub repository links: https://github.com/<owner>/<repo> with optional path.
export const repoUrl = (value, required = true) => {
  const v = https(value, 'GitHub repository link')
  if (!v && !required) return ''
  const u = new URL(v)
  check(/^github\.com$/.test(u.hostname) && /^\/[^/]+\/[^/]+/.test(u.pathname) && !/^\//.test(u.search) , 'Use a GitHub repository link such as https://github.com/user/repository.')
  return v
}
export const date = (value, label) => {
  const v = String(value || '').trim()
  check(/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(dateMs(v)), `Check the ${label} date.`)
  return v
}
export const studentIdPattern = /^[A-Z0-9][A-Z0-9-]{2,24}$/
export function csv(text, maxRows = 200) {
  // Minimal RFC 4180 parser: quoted fields, escaped quotes, commas and line breaks inside quotes.
  check(typeof text === 'string' && text.length <= 120000, 'Use a CSV file smaller than 120 KB.')
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const clean = rows.filter((r) => r.some((c) => c.trim()))
  check(clean.length, 'The CSV file is empty.')
  check(clean.length - 1 <= maxRows, `Import at most ${maxRows} rows at a time.`)
  const header = clean[0].map((h) => normal(h).replace(/^\ufeff/, ''))
  const required = ['email', 'name', 'studentid']
  check(required.every((k) => header.includes(k)), 'The CSV needs columns: email, name, studentId, team, supervisor, duration.')
  const out = []
  for (const [index, cells] of clean.slice(1).entries()) {
    const record = Object.fromEntries(header.map((k, i) => [k, (cells[i] ?? '').trim()]))
    out.push({ line: index + 2, record })
  }
  return out
}
