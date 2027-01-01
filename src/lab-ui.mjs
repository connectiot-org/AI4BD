import { esc, icon, link, button, form, field, select, tick, hidden, panel, page, section, when, day, submit } from './ui.mjs'
import { cfg } from './db.mjs'
import { pageSize } from './lab-data.mjs'

// Interface components of the private research lab. Scoped styles live in
// lab.css (class prefix "lab-"), so the public site's stylesheet is untouched.
export const nav = [
  ['Workspace', [
    ['/dashboard', 'Dashboard', 'layout-dashboard'], ['/lab/tasks', 'My Tasks', 'circle-check'], ['/lab/projects', 'My Projects', 'folder-open'],
    ['/lab/reports', 'Weekly Reports', 'file-text'], ['/lab/submissions', 'Submissions', 'notebook-pen'], ['/lab/calendar', 'Calendar', 'calendar-days'],
  ]],
  ['Research', [
    ['/lab/experiments', 'Research Experiments', 'cpu'], ['/lab/ideas', 'Research Ideas', 'compass'], ['/lab/publications', 'Publications', 'book-open'],
    ['/lab/datasets', 'Dataset Resources', 'chart-no-axes-combined'],
  ]],
  ['Lab', [
    ['/lab/announcements', 'Announcements', 'mail'], ['/lab/team', 'Team Directory', 'users'], ['/lab/resources', 'Research Resources', 'library'],
    ['/student', 'Learning Platform', 'graduation-cap'],
  ]],
  ['Personal', [
    ['/lab/profile', 'My Profile', 'user-round'], ['/lab/skills', 'My Skills', 'layers'], ['/lab/reviews', 'Reviews', 'history'],
    ['/dashboard/certificates', 'Certificates', 'graduation-cap'], ['/lab/documents', 'Internship Documents', 'file-text'],
    ['/notifications', 'Notifications', 'mail'], ['/account/security', 'Settings', 'lock-keyhole'],
  ]],
]
export const adminNav = [
  ['Administration', [
    ['/admin', 'Overview', 'layout-dashboard'], ['/admin?tab=students', 'Students', 'users'], ['/admin?tab=projects', 'Projects', 'folder-open'],
    ['/admin?tab=tasks', 'Tasks', 'circle-check'], ['/admin?tab=weekly-reports', 'Weekly Reports', 'file-text'], ['/admin?tab=submissions', 'Submissions', 'notebook-pen'],
  ]],
  ['Lab content', [
    ['/admin?tab=lab-content', 'Publications & resources', 'book-open'], ['/admin?tab=announcements', 'Announcements', 'mail'],
    ['/admin?tab=meetings', 'Meetings', 'calendar-days'], ['/admin?tab=teams', 'Teams', 'users'], ['/admin?tab=documents', 'Documents', 'file-text'],
  ]],
  ['Account', [
    ['/admin?tab=audit', 'Audit history', 'history'], ['/admin?tab=settings', 'Lab settings', 'layers'], ['/admin?tab=reviews', 'Site administration', 'briefcase-business'],
    ['/notifications', 'Notifications', 'mail'], ['/account/security', 'Account security', 'lock-keyhole'],
  ]],
]
export const activeUrl = (c, url) => {
  const [path, query] = url.split('?')
  const tab = new URLSearchParams(query || '').get('tab')
  return c.path === path && (tab ? c.params.get('tab') === tab : !c.params.get('tab'))
}
export async function labShell(c, p) {
  const groups = c.labRole === 'admin' ? adminNav : nav
  const unread = (c.unread = c.unread ?? await c.db.unreadCount(c.user))
  const item = ([url, label, symbol]) => `<a href="${url}" ${activeUrl(c, url) ? 'aria-current="page"' : ''}>${icon(symbol, 18)}${esc(label)}${url === '/notifications' && unread ? `<span class="rail-count">${unread}</span>` : ''}</a>`
  const group = ([name, rows]) => `<div class="rail-group"><strong>${esc(name)}</strong>${rows.map(item).join('')}</div>`
  c.member = true
  c.lab = true
  p.body = `<div class="member-shell lab-shell"><aside class="member-sidebar lab-sidebar">
    <button type="button" aria-expanded="false" aria-controls="rail" data-rail-toggle>${icon('menu')}Menu${icon('chevron-down')}</button>
    <div role="navigation" aria-label="${c.labRole === 'admin' ? 'Administration' : 'Research lab member portal'}" id="rail">${groups.map(group).join('')}
    ${form('logout', '', 'Sign out', 'mini')}</div></aside>
    <div class="member-main">${p.body}</div></div>`
}
export const labPage = (title, body, summary = '') => ({ title, body: `<div class="lab">${body}</div>`, summary })
// The summary is plain text and is escaped. A status badge is passed separately,
// because it is markup that badge() builds from a fixed list of statuses.
export const head = (title, summary = '', action = '', status = '') =>
  `<div class="lab-head"><div><h1>${esc(title)}</h1>${status ? `<p class="lab-head-status">${status}${summary ? ' <span>· ' + esc(summary) + '</span>' : ''}</p>` : summary ? `<p>${esc(summary)}</p>` : ''}</div>${action ? `<div class="lab-actions">${action}</div>` : ''}</div>`
export const stats = (rows) => `<div class="lab-stats">${rows.map(([label, value, href]) => `<a class="lab-stat" href="${esc(href || '/dashboard')}"><strong>${esc(value)}</strong><span>${esc(label)}</span></a>`).join('')}</div>`
export const badge = (status) => `<span class="lab-badge lab-${esc(String(status).toLowerCase().replace(/\s+/g, '-'))}">${esc(status)}</span>`
export const emptyState = (title, text, action = '', symbol = 'book-open') =>
  `<div class="lab-empty">${icon(symbol, 28)}<h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`
export const table = (headers, rows, label = 'Records', fallback = '') =>
  rows.length
    ? `<div class="lab-table" role="region" aria-label="${esc(label)}" tabindex="0"><table><thead><tr>${headers.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : fallback || emptyState('Nothing here yet', 'Records will appear here when they are added.')
export const card = (title, body, action = '') =>
  `<section class="lab-card"><div class="lab-card-head"><h2>${esc(title)}</h2>${action}</div>${body}</section>`
// Cards are passed one per argument; a final bare word is the grid modifier (two, three).
export const grid = (...parts) => {
  const cls = parts.length > 1 && /^[a-z-]+$/.test(parts.at(-1)) ? parts.pop() : ''
  return `<div class="lab-grid ${cls}">${parts.join('')}</div>`
}
export const avatar = (profile, name = '') =>
  profile?.photo
    ? `<img class="lab-avatar" src="/files/${esc(profile.photo)}" width="44" height="44" alt="">`
    : `<span class="lab-avatar" aria-hidden="true">${esc(String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''))}</span>`
export const area = (name, label, value = '', required = true, attrs = '') =>
  `<label>${esc(label)}${required ? ' <span aria-hidden="true">*</span>' : ''}<textarea name="${name}" rows="4" ${required ? 'required' : ''} maxlength="4000" ${attrs}>${esc(value)}</textarea></label>`
export const para = (label, value) => (value ? `<p><strong>${esc(label)}</strong> ${esc(value)}</p>` : '')
export const list = (items) => (items.length ? `<ul class="lab-list">${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : emptyState('Nothing here yet', 'Records will appear here when they are added.'))
export const fileInput = (name, label, accept) =>
  `<label>${esc(label)}<input class="lab-upload" type="file" name="${name}" accept="${accept}"></label>`
export const uploadButton = (purpose, label, attrs = '') =>
  `<button type="button" class="btn outline lab-file" data-upload="${purpose}" ${attrs}>${icon('plus', 18)}${esc(label)}</button>`
export { esc, icon, link, button, form, field, select, tick, hidden, panel, page, section, when, day, submit }
export const pageSizeLabel = pageSize
export { cfg }
