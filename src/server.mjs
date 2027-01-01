import {
  database,
  cfg,
  live,
  hash,
  check,
  HTTPError,
  flush,
  enabled,
  canSign,canRecover,
  canMail,
  practice,
  write,
  log,
  schemaVersion,
  configurationProblems,
} from './db.mjs'
import { requiresClaim } from './identity.mjs'
import { labAction } from './lab-actions.mjs'
import { storeFile, readFile } from './lab-files.mjs'
import { labRole, kinds } from './lab-data.mjs'
import { maxBytes, storageMode } from './storage.mjs'
import { catalog, roleFor, base } from './catalog.mjs'
import { assistantState } from './assistant.mjs'
import { release } from './release.mjs'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { shelf, pathFor } from './course-ui.mjs'
import { publicView, knownPaths } from './public.mjs'
import { portal } from './portal.mjs'
import { reminders } from './reminders.mjs'
import { perform } from './actions.mjs'
import {memberShell} from './member-shell.mjs'
import { labRoute } from './lab-pages.mjs'
import { frame, page, section, button, empty, esc } from './ui.mjs'
import { advanceTour, tourStep } from './tour.mjs'
const migrations = new Map(
  Object.entries({
    ...Object.fromEntries(['student', 'instructor', 'business', 'admin'].map(role => ['/demo/' + role, '/tour/' + role])),
    '/instructor': '/teaching',
  '/business-customer': '/business',
  '/certificates': '/dashboard/certificates',
  '/about.html': '/about',
    '/contact.html': '/contact',
    '/privacy.html': '/privacy',
    '/terms.html': '/terms',
    '/donate.html': '/sponsor',
    '/donate': '/sponsor',
    '/research-lab': '/research',
    '/publications': '/research/publications',
    '/fellowships': '/programs',
    '/partner': '/partners',
    '/programmes': '/programs',
  // Registration and the public portal chooser are closed: one private sign-in page remains.
  '/signup': '/login',
  '/portals': '/login',
  '/lab/settings': '/account/security',
  }),
)
const oldPages = new Map([
  ['/index.html', '/'],
  ['/programs.html', '/programs'],
  ['/partner.html', '/partners'],
])
const privatePaths = [
  '/login',
  '/signup',
  '/notifications',
  '/account/profile',
  '/account/security',
  '/forgot-password',
  '/dashboard',
  '/preferences',
  '/admin',
  '/login',
  '/lab',
  '/files',
  '/application/status',
  '/search',
]
export function paths(cat) {
  return [
    ...new Set([
      ...knownPaths,
      ...cat.tracks.map((t) => t.href),
      ...cat.items.map((t) => base(t.type) + '/' + t.slug),
    ]),
  ]
}
export function secure(res) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()',
  )
  res.setHeader('Cache-Control', 'private, no-store')
}
// Every state-changing request must come from this site with the application's
// marker header. Shared by the JSON actions and the file upload endpoint.
function sameOrigin(req) {
  check(req.headers['x-ai4bd'] === '1', 'Use an AI4BD form.', 415)
  const origin = req.headers.origin
  if (origin)
    check(
      origin === cfg.site ||
        origin === (live ? 'https://' : 'http://') + req.headers.host,
      'Reload the form on this site.',
      403,
    )
  check(
    !req.headers['sec-fetch-site'] ||
      req.headers['sec-fetch-site'] === 'same-origin',
    'Use the form on this site.',
    403,
  )
}
async function payload(req) {
  const limit = 128 * 1024
  check(
    req.headers['content-type']?.split(';')[0] === 'application/json',
    'Use an AI4BD form.',
    415,
  )
  sameOrigin(req)
  check(
    !(Number(req.headers['content-length']) > limit),
    'Request too large.',
    413,
  )
  let value = req.body
  if (value === undefined) {
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      check(size <= limit, 'Request too large.', 413)
      chunks.push(chunk)
    }
    value = Buffer.concat(chunks).toString('utf8')
  }
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    try {
      value = JSON.parse(String(value))
    } catch {
      throw new HTTPError('Invalid request.', 400)
    }
  }
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Buffer.byteLength(JSON.stringify(value)) <= limit,
    'Invalid request.',
  )
  for (const [key, v] of Object.entries(value))
    check(
      ['string', 'number'].includes(typeof v) ||
        (key === 'tracks' &&
          Array.isArray(v) &&
          v.every((t) => typeof t === 'string')),
      'Invalid form field.',
    )
  return value
}
// Compare a presented secret with the configured one without leaking timing.
export function secretMatches(presented, configured) {
  if (typeof presented !== 'string' || !configured) return false
  const digest = (v) => createHash('sha256').update(v).digest()
  return timingSafeEqual(digest(presented), digest(configured))
}
// Paths are logged as route shapes: identifiers that could be private or
// act as credentials (certificate codes) never reach the log stream.
export function routeLabel(path) {
  return path.replace(
    /^\/(verify|workspace|student|teaching|business|apply|projects|events|lab|files|admin)\/[^/]+/,
    (_, prefix) => '/' + prefix + '/:id',
  )
}
let lastReadinessLog = 0
async function route(req, res, requestId) {
  secure(res)
  const send = (code, data, type = 'text/html') => {
    res.statusCode = code
    res.setHeader('Content-Type', type + '; charset=utf-8')
    res.end(req.method === 'HEAD' ? undefined : data)
  }
  const json = (code, value) =>
    send(code, JSON.stringify(value), 'application/json')
  let c = null,
    actionName = '',
    routePath = ''
  try {
    const u = new URL(req.url, 'http://localhost')
    if (u.pathname === '/api/site' && u.searchParams.has('__route'))
      u.pathname = '/' + u.searchParams.get('__route').replace(/^\/+/, '')
    u.searchParams.delete('__route')
    // Hosting-only query parameters must stay out of page links and return URLs.
    for (const key of [...u.searchParams.keys()]) {
      if (key.startsWith('_vercel_') || key === 'x-vercel-protection-bypass')
        u.searchParams.delete(key)
    }
    const bn = /^\/bn(?:\/|$)/.test(u.pathname)
    const path =
      (bn ? u.pathname.slice(3) : u.pathname).replace(/\/+$/, '') || '/'
    routePath = path
    const l = (a, b) => (bn ? b : a)
    if (req.method === 'POST')
      check(path === '/actions' || path === '/files', 'Unknown action.', 404)
    else
      check(['GET', 'HEAD'].includes(req.method), 'Method not supported.', 405)
    if (migrations.has(path)) {
      res.writeHead(308, {
        Location: (bn ? '/bn' : '') + migrations.get(path) + u.search,
      })
      return res.end()
    }
    const indexed = cfg.index && cfg.site
    if (path === '/robots.txt')
      return send(
        200,
        indexed
          ? 'User-agent: *\nDisallow: /admin\nDisallow: /dashboard\nDisallow: /actions\nDisallow: /lab\nDisallow: /files\nDisallow: /login\nSitemap: ' +
              cfg.site +
              '/sitemap.xml\n'
          : 'User-agent: *\nDisallow: /\n',
        'text/plain',
      )
    // Liveness answers without touching storage: it only proves the process runs.
    if (path === '/health/live')
      return json(200, { ok: true, release: release.sha ? release.sha.slice(0, 7) : null })
    // Readiness is independent of demo state. No identities, endpoints or keys.
    if (path === '/health/ready') {
      let connected = false,
        schema = 'missing'
      if (enabled) {
        try {
          const { read } = await database()
          await read.get('settings', 'site')
          connected = true
          schema =
            (await read.get('schema', 'version'))?.version === schemaVersion
              ? 'current'
              : 'outdated'
        } catch { /* an unavailable database must fail readiness */ }
      }
      const missing = configurationProblems()
      const ok =
        connected && schema === 'current' && canSign && !practice && missing.length === 0
      if (!ok && Date.now() - lastReadinessLog > 60000) {
        lastReadinessLog = Date.now()
        log('warn', 'readiness_failed', {
          storage: connected,
          schema,
          missing: missing.join(','),
        })
      }
      return json(ok ? 200 : 503, {
        ok, storage: connected ? (practice ? 'local' : 'connected') : enabled ? 'unavailable' : 'missing',
        authentication: practice ? 'local' : canSign ? 'configured' : 'unavailable',
        passwordRecovery:canRecover?'configured':'unavailable',
        emailNotifications: canMail ? 'configured' : 'in-app',
        // Reports configuration only. The provider endpoint and key never leave the server.
        assistant: assistantState(),
        // Where private uploads are kept; no endpoints or keys are revealed.
        fileStorage: storageMode,
        schema,
        schemaVersion,
        release: release.sha ? release.sha.slice(0, 7) : null,
        version: release.version,
        // Names of required settings that are absent or invalid; values are never included.
        missing,
      })
    }
    const { read: db } = await database()
    if (path === '/api/cron') {
      check(
        cfg.cron && secretMatches(
          req.headers.authorization?.replace(/^Bearer /, ''),
          cfg.cron,
        ),
        'Not authorised.',
        403,
      )
      const queued = await write(tx=>reminders(tx))
      const pending = (await db.list('mail'))
        .filter((m) => m.state === 'pending' && m.attempts < 5)
        .slice(-5)
      await Promise.all(pending.map((m) => flush(m.id)))
      return json(200, { queued, attempted: pending.length })
    }
    const session =
      req.headers.cookie?.match(/(?:^|;\s*)ai4bd=([a-f0-9]{64})(?:;|$)/)?.[1] ||
      ''
    const acc = session && (await db.get('session', hash(session)))
    let user = acc && acc.expires > Date.now() ? acc.owner : ''
    if(user && acc.unverified && await requiresClaim(db,user))user=''
    // A suspended or archived intern loses access at once, including live sessions.
    if(user){
      const intern=await db.get(kinds.student,hash(user))
      if(intern&&intern.status!=='Active'){
        user=''
        await write(tx=>tx.del('session',hash(session))).catch(()=>{})
      }
    }
    // Restricted sessions until the mandatory step is completed.
    const gate=!user?'':acc.mustChange?'password':acc.mfaRequired?'mfa':acc.mfaPending?'pending':''
    const allowed={password:['changePassword','logout','logoutAll'],mfa:['lab.mfaSetup','lab.mfaConfirm','changePassword','logout','logoutAll'],pending:['mfa','logout','logoutAll']}
    const ip = String(
      (process.env.VERCEL && req.headers['x-forwarded-for']) ||
        req.socket?.remoteAddress ||
        'local',
    )
      .split(',')[0]
      .trim()
    const onboarding=!!(user && acc.onboarding)
    if (req.method === 'POST' && path === '/files') {
      sameOrigin(req)
      check(user&&!gate,'Sign in to continue.',401)
      const header=(name)=>{try{return decodeURIComponent(String(req.headers[name]||''))}catch{return ''}}
      const purpose=header('x-file-purpose'),student=header('x-file-student')
      check(['photo','document','evidence'].includes(purpose),'Invalid upload.',400)
      check(purpose!=='photo'||!student,'Invalid upload.',400)
      let size=0
      const chunks=[]
      for await(const chunk of req){
        size+=chunk.length
        check(size<=maxBytes,'Files must be smaller than 4 MB.',413)
        chunks.push(chunk)
      }
      const name=header('x-file-name').slice(0,140)
      const stored=await write(db=>storeFile(db,user,{name,bytes:Buffer.concat(chunks),declared:req.headers['content-type']||'',purpose,student,title:header('x-file-title').slice(0,160),category:header('x-file-category').slice(0,60)}))
      return json(200,{ok:true,...stored})
    }
    if (req.method === 'POST') {
      const data = await payload(req)
      // Only the action name is retained for access logs; never the payload.
      actionName = /^[a-z.]{1,30}$/.test(data.action || '') ? data.action : ''
      if(onboarding)check(['details','logout','logoutAll'].includes(data.action),'Complete your profile first.',403)
      if(gate)check(allowed[gate].includes(data.action),gate==='password'?'Set a new password to continue.':gate==='mfa'?'Set up multi-factor authentication to continue.':'Finish signing in to continue.',403)
      if (data.action === 'tour') return json(200, advanceTour(data,req,res,live))
      if(typeof data.action==='string'&&data.action.startsWith('lab.'))
        return json(200,await labAction(data,{user,session,db}))
      const output = await perform(data, {
        onboarding,
        user,
        session,
        db,
        ip,
      })
      if ('cookie' in output) {
        res.setHeader(
          'Set-Cookie',
          'ai4bd=' +
            output.cookie +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
            (output.cookie ? 604800 : 0) +
            (live ? '; Secure' : ''),
        )
        delete output.cookie
      }
      return json(200, output)
    }
    if(onboarding && !['/account/profile','/privacy','/terms'].includes(path)){
      res.writeHead(303,{Location:(bn?'/bn':'')+'/account/profile'})
      return res.end()
    }
    const open=['/account/security','/privacy','/terms']
    if((gate==='password'||gate==='mfa')&&!open.includes(path)){
      res.writeHead(303,{Location:'/account/security'+(gate==='mfa'?'?mfa=1':'?required=1')})
      return res.end()
    }
    if(gate==='pending'&&path!=='/login'){
      res.writeHead(303,{Location:'/login?mfa=1'})
      return res.end()
    }
    // Private files: the ownership check happens before any byte is read.
    const file=path.match(/^\/files\/(FILE-[A-F0-9]{12})$/)
    if(file){
      const data=await readFile(db,user,file[1])
      res.setHeader('Content-Type',data.type)
      res.setHeader('Content-Length',data.bytes.length)
      res.setHeader('Content-Disposition',(data.type.startsWith('image/')?'inline':'attachment')+'; filename="'+data.name.replace(/[^\w.-]/g,'_')+'"')
      res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox")
      return res.end(req.method==='HEAD'?undefined:data.bytes)
    }
    const [cat, role] = await Promise.all([catalog(db), roleFor(db, user)])
    if (path === '/sitemap.xml') {
      const urls = indexed
        ? [...paths(cat),...(await shelf(db)).map(x=>pathFor(x.id))]
            .filter((p) => !privatePaths.includes(p))
            .flatMap((p) => [p, '/bn' + p])
        : []
      return send(
        200,
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          urls
            .map((p) => '<url><loc>' + esc(cfg.site + p) + '</loc></url>')
            .join('') +
          '</urlset>',
        'application/xml',
      )
    }
    c = {
      bn,
      path,
      onboarding,
      tourStep: tourStep(req),
      params: u.searchParams,
      query: u.search,
      user,
      role,
      cat,
      db,
      l,
      // Hosted deployments without storage render static content; say so honestly.
      storageUnavailable: live && !enabled,
      unverified: !!(user && acc.unverified),
      gate,
      labRole: await labRole(db, user),
      private:
        path.startsWith('/tour/') ||
        privatePaths.includes(path) ||
        path.startsWith('/apply/') ||
        path.startsWith('/workspace/') ||
        path.startsWith('/lab') ||
        oldPages.has(path),
    }
    if (oldPages.has(path)) {
      const p = page(
        'Page moved',
        section(
          '',
          empty(
            'Page moved',
            'Continue to the updated website.',
            button(oldPages.get(path), 'Continue'),
          ),
        ),
      )
      return send(
        200,
        frame(c, p).replace(
          '</head>',
          '<script defer src="/assets/legacy.js"></script></head>',
        ),
      )
    }
    const p = (await portal(c)) || (path.startsWith('/lab') ? await labRoute(c) : null) || (await publicView(c))
    check(p, 'This page could not be found.', 404)
    if (enabled && req.method === 'GET') {
      const event = cat.tracks.some((t) => t.href === path)
        ? 'program_view'
        : path === '/programs/compare'
          ? 'compare_open'
          : path.startsWith('/projects/')
            ? 'project_view'
            : ''
      // Counters are single atomic statements outside the global write lock, so
      // anonymous page views never queue behind applications or enrolments.
      if (event)
        await db.count(event).catch((error) =>
          log('warn', 'counter_failed', { counter: event, error: error.name }),
        )
    }
    await memberShell(c,p)
    return send(p.status || 200, frame(c, p))
  } catch (err) {
    const status = err instanceof HTTPError ? err.status : 500
    if (status === 500)
      log('error', 'request_failed', {
        requestId,
        error: err.name,
        code: err.code || '',
        route: routeLabel(routePath),
        ...(live ? {} : { stack: err.stack }),
      })
    // Authentication and authorization failures are monitored without recording identities.
    if (status === 401 || status === 403)
      log('warn', 'access_denied', { requestId, status, route: routeLabel(routePath), action: actionName, signedIn: !!c?.user })
    const message =
      status === 500
        ? 'We could not complete this request. Please try again later.'
        : err.message
    if (req.method === 'POST') return json(status, { ok: false, message })
    if (!c) return send(status, message, 'text/plain')
    const p = page(
      'Error ' + status,
      section('', empty(status===403&&c.user?c.l('Access required','অনুমতি প্রয়োজন'):String(status), message,
        c.user?button('/dashboard',c.l('Return to my dashboard','ড্যাশবোর্ডে ফিরুন')):button('/', 'Back to AI4BD'))),
    )
    return send(status, frame(c, { ...p, status }))
  }
}

export default async function handler(req, res) {
  const started = performance.now()
  const vercelId = String(req.headers['x-vercel-id'] || '').split('::').pop()
  const requestId = /^[A-Za-z0-9-]{8,80}$/.test(vercelId) ? vercelId : randomUUID()
  res.setHeader('X-Request-Id', requestId)
  let shape = ''
  try {
    const raw =
      new URL(req.url, 'http://localhost').searchParams.get('__route') ||
      req.url.split('?')[0]
    shape = routeLabel('/' + raw.replace(/^\/+/, ''))
  } catch { /* the router reports malformed URLs */ }
  res.once('finish', () => {
    const status = res.statusCode
    log(status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', 'request', {
      requestId,
      method: req.method,
      route: shape,
      status,
      ms: Math.round(performance.now() - started),
    })
  })
  try {
    return await route(req, res, requestId)
  } catch (error) {
    // The router handles its own errors; this only guards the error path itself.
    log('error', 'handler_crash', { requestId, error: error.name })
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end('We could not complete this request. Please try again later.')
    } else res.end()
  }
}
