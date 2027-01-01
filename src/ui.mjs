import icons from './icons.mjs'
import { cfg } from './db.mjs'
import { collections, base, labName, locate, tracks } from './catalog.mjs'
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
export const icon = (name, w = 20) =>
  `<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ''}</svg>`
export const image = (id, alt = '', lazy = true) =>
  `<img src="/assets/images/${esc(id)}.jpg" alt="${esc(alt)}" ${lazy ? 'loading="lazy"' : 'fetchpriority="high"'}>`
// Stored URLs are validated when saved; this render-time check is the backstop
// for records written by other tools or restored from old revisions. Anything
// that is not HTTPS, site-relative, a fragment or a mail link becomes inert.
export const safeUrl = (href) => {
  const value = String(href ?? '').trim()
  return /^(https:\/\/[^\s/]+|\/(?!\/)|#[\w-]*$|mailto:)/i.test(value) && !/[\s"']/.test(value)
    ? value
    : ''
}
export const button = (href, label, style = '', i = 'arrow-up-right') => {
  const url = safeUrl(href)
  return url
    ? `<a class="btn ${style}" href="${esc(url)}">${esc(label)}${i ? icon(i, 18) : ''}</a>`
    : `<span class="btn ${style}">${esc(label)}</span>`
}
export const link = (href, label) => {
  const url = safeUrl(href)
  return url
    ? `<a class="arrowlink" href="${esc(url)}">${esc(label)} ${icon('arrow-right', 18)}</a>`
    : `<span class="arrowlink">${esc(label)}</span>`
}
export const kicker = (text) => `<span class="kicker">${esc(text)}</span>`
export const intro = (t, title, summary = '', action = '', img = '') =>
  `<section class="intro ${img ? 'visual' : ''}"><div class="wrap split"><div>${kicker(t)}<h1>${esc(title)}</h1><p>${esc(summary)}</p>${action ? '<div class="buttons">' + action + '</div>' : ''}</div>${img ? '<figure>' + image(img, '', false) + '</figure>' : ''}</div></section>`
export const head = (title, action = '') =>
  `<div class="section-head"><h2>${esc(title)}</h2>${action}</div>`
export const section = (title, body, action = '', cls = '') =>
  `<section class="section ${cls}"><div class="wrap">${title ? head(title, action) : ''}${body}</div></section>`
export const grid = (body, cols = 3) =>
  `<div class="cards col-${cols}">${body}</div>`
export const tiles = (rows, cols = 3) =>
  grid(
    rows
      .map(
        ([i, t, p, h]) =>
          `<${h ? 'a href="' + esc(h) + '"' : 'article'} class="tile">${icon(i, 30)}<h3>${esc(t)}${h ? icon('arrow-up-right') : ''}</h3><p>${esc(p)}</p></${h ? 'a' : 'article'}>`,
      )
      .join(''),
    cols,
  )
export const note = (text, i = 'circle-check') =>
  `<div class="notice">${icon(i)}<span>${esc(text)}</span></div>`
export const pill = (t) =>
  `<span class="pill ${['Open', 'Enrolled', 'Approved'].includes(t) ? 'ok' : ''}">${esc(t)}</span>`
export const when = (x) =>
  x
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Dhaka',
      }).format(new Date(x)) + ' Dhaka'
    : 'To be announced'
export const day = (x) =>
  x
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeZone: 'Asia/Dhaka',
      }).format(new Date(x))
    : ''
export const dt = (x) =>
  x ? new Date(Date.parse(x) + 21600000).toISOString().slice(0, 16) : ''
export const fields = (body) => `<div class="fields">${body}</div>`
export const hidden = (k, v) =>
  `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`
export const field = (
  name,
  label,
  val = '',
  type = 'text',
  required = true,
  attrs = '',
) =>
  `<label>${esc(label)}${required ? ' <span aria-hidden="true">*</span>' : ''}${type === 'area' ? `<textarea name="${name}" rows="4" ${required ? 'required' : ''} ${attrs}>${esc(val)}</textarea>` : `<input type="${type}" name="${name}" value="${esc(val)}" ${required ? 'required' : ''} ${attrs}>`}</label>`
export const select = (name, label, opts, v = '', required = true) =>
  `<label>${esc(label)}${required ? ' *' : ''}<select name="${name}" ${required ? 'required' : ''}>${opts
    .map((o) => {
      const [k, t] = Array.isArray(o) ? o : [o, o]
      return `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`
    })
    .join('')}</select></label>`
export const tick = (name, t, checked = false, req = false, v = 'yes') =>
  `<label class="tick"><input type="checkbox" name="${name}" value="${esc(v)}" ${checked ? 'checked' : ''} ${req ? 'required' : ''}> ${esc(t)}</label>`
export const consent = () =>
  tick(
    'consent',
    'I agree to the use of my details to process this request.',
    false,
    true,
  ) +
  `<small>Read the <a href="/privacy" target="_blank" rel="noopener">data notice</a> and <a href="/terms" target="_blank" rel="noopener">terms</a>.</small>`
export const submit = (label, extra = '') =>
  `<button type="submit" class="btn" ${extra}>${esc(label)}${icon('arrow-right', 17)}</button>`
export const form = (action, body, label = '', cls = '') =>
  `<form class="post ${cls}" method="post" action="/actions" data-action="${action}">${hidden('action', action)}${body}${label ? submit(label) : ''}<div class="status" role="status" aria-live="polite"></div></form>`
export const panel = (title, body, cls = '') =>
  `<div class="panel ${cls}"><h2>${esc(title)}</h2>${body}</div>`
export const page = (title, body, summary = '') => ({ title, body, summary })
export const empty = (title, text, action = '') =>
  `<div class="empty">${icon('book-open', 32)}<h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`
export const details = (title, body) =>
  `<details class="record"><summary>${esc(title)} ${icon('chevron-down')}</summary><div>${body}</div></details>`
const track = (t) => [t.href, t.title, t.bnTitle]
export const navGroups = [
  [
    'Programmes',
    'প্রোগ্রাম',
    [
      ['/programs', 'All fellowships', 'সব ফেলোশিপ'],
      ...tracks.slice(0, 3).map(track),
      ['/programs/compare', 'Compare tracks', 'তুলনা করুন'],
      ['/learn', 'Learning hub', 'শেখার উপকরণ'],
      [
        '/learn/bangla-ai-simulator',
        'Bangla AI simulator',
        'বাংলা এআই সিমুলেটর',
      ],
    ],
  ],
  [
    'Research',
    'গবেষণা',
    [
      ['/research', labName, labName],
      ...tracks.slice(3).map(track),
      ['/research/publications', 'Publications', 'প্রকাশনা'],
      ['/research/projects', 'Research projects', 'গবেষণা প্রকল্প'],
      ['/research/rd', 'AI R&D', 'এআই গবেষণা ও উন্নয়ন'],
      ['/research/researchers', 'Researchers', 'গবেষক'],
      ['/education-council', 'Education council', 'শিক্ষা ফোরাম'],
    ],
  ],
  [
    'Community',
    'কমিউনিটি',
    [
      ['/projects', 'Project gallery', 'প্রকল্প'],
      ['/mentorship', 'Mentorship', 'মেন্টরশিপ'],
      ['/mentors', 'Mentor directory', 'মেন্টর'],
      ['/events', 'Events & Project Showcase', 'ইভেন্ট'],
      ['/career-support', 'Career support', 'ক্যারিয়ার সহায়তা'],
      ['/opportunities', 'Student opportunities', 'সুযোগ'],
      ['/alumni', 'Alumni', 'অ্যালামনাই'],
      ['/stories', 'Stories & news', 'খবর ও গল্প'],
    ],
  ],
  [
    'Get involved',
    'যুক্ত হোন',
    [
      ['/partners', 'Partner with us', 'অংশীদার হোন'],
      ['/mentorship/apply', 'Become a mentor', 'মেন্টর হোন'],
      ['/volunteer', 'Volunteer', 'স্বেচ্ছাসেবা'],
      ['/hire-talent', 'Hire talent', 'নিয়োগ দিন'],
      ['/sponsor', 'Sponsor a cohort', 'সহায়তা করুন'],
      ['/services', 'Consulting & workshops', 'পরামর্শ ও কর্মশালা'],
      ['/careers', 'Careers at AI4BD', 'নিয়োগ'],
    ],
  ],
  [
    'About',
    'পরিচিতি',
    [
      ['/about', 'About AI4BD', 'পরিচিতি'],
      ['/team', 'Our team', 'আমাদের টিম'],
      ['/impact', 'Impact', 'প্রভাব'],
      ['/reports', 'Reports', 'রিপোর্ট'],
      ['/funders', 'Supporters', 'সহায়তাকারী'],
      ['/press', 'Press room', 'সংবাদ'],
      ['/faq', 'FAQs', 'প্রশ্নোত্তর'],
      ['/contact', 'Contact', 'যোগাযোগ'],
    ],
  ],
]
const brand = `<a class="brand" href="/" aria-label="AI4BD home"><img width="39" height="39" src="/assets/images/favicon.svg" alt="">AI4BD</a>`
export function cards(items, c, cols = 3) {
  return grid(
    items
      .map((row) => {
        const a = locate(row, c.bn),
          end =
            ['careers', 'opportunities'].includes(row.type) &&
            Date.parse(row.date) < Date.now()
        return `<a class="story" href="${base(row.type)}/${esc(row.slug)}"><div class="thumb">${image(a.image)}</div><div class="storytext"><span>${esc(a.tag)}${a.date ? ' &nbsp; / &nbsp; ' + day(a.date) : ''}${end ? ' / Closed' : ''}</span><h3>${esc(a.title)} ${icon('arrow-up-right', 21)}</h3><p>${esc(a.summary)}</p></div></a>`
      })
      .join(''),
    cols,
  )
}
export function searchIndex(c) {
  return [
    ...navGroups.flatMap(([g, b, rs]) =>
      rs.map(([url, en, bn]) => ({
        url,
        title: c.bn ? bn : en,
        tag: c.bn ? b : g,
        text: en + ' ' + bn,
      })),
    ),
    ...c.cat.items.map((t) => ({
      url: base(t.type) + '/' + t.slug,
      title: locate(t, c.bn).title,
      tag: collections[t.type][0],
      text: [t.title, t.summary, t.bnTitle, t.bnSummary, t.authors, t.tag].join(
        ' ',
      ),
    })),
    {
      url: '/login',
      title: 'Sign in',
      tag: 'Account',
      text: 'Research Lab Member Portal লগইন',
    },
  ]
}
export function frame(c, p) {
  const { bn, path, user, cat, l } = c,
    s = cat.settings
  const nav = navGroups
    .map(
      ([en, b, rows]) =>
        `<details><summary>${bn ? b : en}${icon('chevron-down', 14)}</summary><div class="drop">${rows.map(([u, e, t]) => `<a href="${u}" ${path === u ? 'aria-current="page"' : ''}>${esc(bn ? t : e)}</a>`).join('')}</div></details>`,
    )
    .join('')
  const langurl = esc((bn ? '' : '/bn') + path + c.query)
  const strip =
    s.announcement &&
    (!s.from || Date.parse(s.from) <= Date.now()) &&
    (!s.until || Date.parse(s.until) > Date.now())
      ? `<div class="announcement">${s.link ? link(s.link, s.announcement) : esc(s.announcement)}<button data-dismiss aria-label="Close">${icon('x', 16)}</button></div>`
      : ''
  const index = cfg.index && cfg.site && !c.private && !p.status
  const canonical = esc(cfg.site + (bn ? '/bn' : '') + path)
  // A hosted site without storage still renders static content. Say so instead of
  // presenting empty lists as if they were the current intakes and courses.
  const storageNotice = c.storageUnavailable
    ? `<div class="locale-note storage-notice" role="status"><div class="wrap">${l('Some live information, including intakes, courses and applications, is temporarily unavailable. Please try again later or write to ', 'কিছু সরাসরি তথ্য — ব্যাচ, কোর্স ও আবেদন — সাময়িকভাবে অনুপলব্ধ। পরে আবার চেষ্টা করুন বা ')}<a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a>${l('.', '‑এ যোগাদান করুন।')}</div></div>`
    : ''
  const body = c.member&&c.lab ?
    `<header class="member-header lab-header"><div class="wrap navbar">${brand}<div class="member-id"><a href="/notifications" class="lab-bell">${icon('mail',18)}<span>Notifications</span>${c.unread?'<span class="rail-count">'+Number(c.unread)+'</span>':''}</a><span>${esc(user)}</span><a href="/account/security" aria-label="Account security">${icon('user-round',18)}</a></div></div></header><main id="main">${p.body}</main>` :
    c.member ?
    `<header class="member-header"><div class="wrap navbar">${brand}<div class="member-id"><span>${esc(user)}</span><a data-language href="${langurl}">${bn?'EN':'বাংলা'}</a></div></div></header><main id="main">${p.body}</main>` :
    strip +
    `<header><div class="wrap navbar">${brand}<nav id="mainnav" aria-label="Main">${nav}</nav>
 <div class="tools"><a class="onlyicon" aria-label="Search" href="/search">${icon('search', 20)}</a><a class="lang" data-language href="${langurl}">${bn ? 'EN' : 'বাংলা'}</a><a class="onlyicon account" aria-label="${user ? l('My dashboard','আমার ড্যাশবোর্ড') : l('Sign in','লগইন')}" href="${user ? '/dashboard' : '/login'}">${icon(user ? 'layout-dashboard' : 'user-round')}<span>${user ? l('Dashboard','ড্যাশবোর্ড') : l('Sign in','লগইন')}</span></a><button aria-label="Menu" class="onlyicon mobile" aria-expanded="false" aria-controls="mainnav">${icon('menu', 24)}</button></div></div></header>
 <main id="main">${storageNotice}${bn && path !== '/' ? '<div class="locale-note"><div class="wrap">কিছু তথ্য ও ফর্মের ইংরেজি সংস্করণ দেখানো হচ্ছে।</div></div>' : ''}${p.body}</main>
 <footer><div class="wrap"><div class="footlinks"><div>${brand}<p>${l('AI education, applied research and career development for Bangladesh.', 'বাংলাদেশের জন্য এআই শিক্ষা, গবেষণা ও ক্যারিয়ার উন্নয়ন।')}</p><a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a></div>
 ${[
   [l('Explore', 'অন্বেষণ'), [0, 0], ['courses'], [1, 0], [2, 0], [2, 3], [2, 4]],
   [l('Connect', 'যোগাযোগ'), [2, 1], [3, 0], [3, 4], [3, 6], [4, 7]],
   ['AI4BD', [4, 0], [4, 2], [2, 7], [4, 6]],
 ]
   .map(
     ([title, ...arr]) =>
       `<div><strong>${title}</strong>${arr
         .map(([x, y]) => {
           if(x==='courses')return '<a href="/learn#courses">'+l('Short courses','স্বল্পমেয়াদি কোর্স')+'</a>'
           const [href, t, b] = navGroups[x][2][y]
           return `<a href="${href}">${bn ? b : t}</a>`
         })
         .join('')}</div>`,
   )
   .join('')}
 <div><strong>${l('Stay informed', 'আপডেট নিন')}</strong><p>${l('Get new calls, events and research updates by email.', 'ইমেইলে নতুন ব্যাচ, ইভেন্ট ও গবেষণার খবর পান।')}</p>${link('/subscribe', l('Subscribe', 'নিবন্ধন করুন'))}</div></div>
 <div class="footbase"><span>© ${new Date().getFullYear()} AI4BD</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/preferences">Email preferences</a><a href="${user?'/dashboard':'/login'}">${user ? 'My dashboard' : 'Sign in'}</a></div></div></footer>`
  const description = esc(
    p.summary ||
      p.title +
        ` — AI4BD Accelerate and ${labName}. AI education and research for Bangladesh.`,
  )
  return `<!doctype html><html lang="${bn && !c.lab ? 'bn' : 'en-GB'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(p.title)} | AI4BD</title><meta name="description" content="${description}"><meta name="robots" content="${index ? 'index,follow' : 'noindex,nofollow'}"><meta name="theme-color" content="#801323"><meta property="og:title" content="${esc(p.title)} | AI4BD"><meta property="og:description" content="${description}">${cfg.site && !c.private && !p.status ? `<link rel="canonical" href="${canonical}"><link rel="alternate" hreflang="en" href="${esc(cfg.site + path)}"><link rel="alternate" hreflang="bn" href="${esc(cfg.site + '/bn' + path)}"><meta property="og:image" content="${esc(cfg.site)}/assets/images/${path.startsWith('/research') ? 'lab' : 'seminar'}.jpg">` : ''}<link rel="icon" href="/assets/images/favicon.svg"><link rel="stylesheet" href="/assets/site.css">${path.startsWith('/learn')||path==='/programs/ai-marketing'||c.private?'<link rel="stylesheet" href="/assets/courses.css">':''}<script defer src="/assets/client.js"></script>${c.private ? '<link rel="stylesheet" href="/assets/portal.css"><script defer src="/assets/portal.js"></script>' : ""}${c.lab || /data-mfa-setup|data-upload-form|data-csv|data-draft|data-upload=/.test(p.body) ? '<link rel="stylesheet" href="/assets/lab.css"><script defer src="/assets/lab.js"></script>' : ""}${path === '/' ? '<script defer src="/assets/field.js"></script>' : ''}${path === '/learn/bangla-ai-simulator' ? '<script defer src="/assets/simulator.js"></script>' : ''}</head><body class="${path.startsWith('/research') ? 'lab' : ''}"><a class="skip" href="#main">Skip to content</a>${bn && !c.lab ? body.replace(/(?<!data-language )(href|action)="\/(?!assets\/|bn\/|\/|actions)/g, '$1="/bn/') : body}<noscript>Enable JavaScript to use forms and interactive controls.</noscript></body></html>`
}
