import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { workspaces } from '../src/workspaces.mjs'

// Read-only deployment verification. The target is always explicit: checking the
// wrong site by mistake must fail loudly instead of reporting a false "ready".
//
//   npm run check:live -- --url https://ai4bd-gamma.vercel.app/
//   npm run check:live -- --url <preview origin> --sha <commit> --forms
//
// Exit codes: 0 ready and identity verified · 1 not ready · 2 usage or network
// error · 3 the target is not the expected deployment.

// Known origins of a different, earlier release of the application.
export const retiredOrigins = ['https://ai4bd.vercel.app']
export const usage = `Usage: npm run check:live -- --url <https origin> [--sha <commit>] [--forms] [--allow-retired]
  --url            required; the deployment to verify, e.g. https://ai4bd-gamma.vercel.app
  --sha            expected release commit (default: the current git HEAD)
  --forms          also verify sign-up, sign-in and recovery forms (staging integration checks)
  --allow-retired  permit a known retired origin`

export function parseArgs(argv) {
  const out = { url: '', sha: '', forms: false, allowRetired: false, error: '' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--url') out.url = argv[++i] || ''
    else if (a === '--sha') out.sha = argv[++i] || ''
    else if (a === '--forms') out.forms = true
    else if (a === '--allow-retired') out.allowRetired = true
    else out.error = 'Unknown argument: ' + a
  }
  if (!out.url) out.error = 'Missing --url.\n' + usage
  else {
    let u
    try {
      u = new URL(out.url)
    } catch {
      out.error = '--url must be a full HTTPS origin.'
    }
    if (u && (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash ||
      (u.pathname !== '/' && u.pathname !== '')))
      out.error = '--url must be an HTTPS origin without a path, query or credentials.'
    else if (u) out.url = u.origin
  }
  if (out.sha && !/^[a-f0-9]{7,40}$/.test(out.sha)) out.error = '--sha must be a git commit hash.'
  return out
}
export function localHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

export async function checkSite(request = fetch, options = {}) {
  const origin = String(options.url || '').replace(/\/+$/, '')
  const sha = String(options.sha || '').toLowerCase()
  const result = {
    ok: false,
    origin,
    verdict: 'not-ready',
    release: null,
    state: null,
    checks: {},
    problems: [],
  }
  // The most severe verdict wins: a wrong target outranks a mere readiness failure.
  const rank = { 'not-ready': 1, error: 2, 'wrong-deployment': 3 }
  const fail = (verdict, message) => {
    if (rank[verdict] > rank[result.verdict]) result.verdict = verdict
    result.problems.push(message)
  }
  if (retiredOrigins.includes(origin) && !options.allowRetired)
    fail('wrong-deployment', origin + ' is a retired deployment of an earlier release.')
  // Redirects are inspected rather than followed: a deployment behind Vercel
  // Authentication answers with a login redirect, which must be reported as
  // such instead of a generic network failure.
  class DeploymentError extends Error {}
  const read = async (path) => {
    if (!/^https:\/\/[a-z0-9.-]+$/i.test(origin)) throw new DeploymentError('Invalid origin')
    const response = await request(origin + path, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20000) })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location') || ''
      if (/^https:\/\/vercel\.com\/sso-api\?/.test(location) || response.type === 'opaqueredirect')
        throw new DeploymentError('the deployment is protected by Vercel Authentication (login redirect). Verify it with an authorised client (`vercel curl <url>` or a Vercel MCP connection), or check the production URL.')
      throw new DeploymentError('it redirected to ' + (location.split('?')[0] || 'another address') + ' instead of answering.')
    }
    return response
  }
  let state
  try {
    // Every probe tolerates a non-JSON answer: an unrelated site must fail, not crash.
    const probe = async (path) => {
      const response = await read(path)
      let body = null
      try {
        body = await response.json()
      } catch { /* not JSON */ }
      return { response, body }
    }
    const live = await probe('/health/live')
    result.checks.live = live.response.ok && live.body?.ok === true
    if (!result.checks.live) fail('not-ready', 'Liveness probe failed.')
    const ready = await probe('/health/ready')
    state = ready.body || {}
    result.state = state
    result.state = state
    result.release = typeof state.release === 'string' ? state.release : null
    result.checks.ready =
      ready.response.status === 200 && state.ok === true && state.storage === 'connected' &&
      state.authentication === 'configured' && state.passwordRecovery === 'configured'
    if (!result.checks.ready)
      fail('not-ready', 'Readiness reports ' + JSON.stringify({
        ok: state.ok, storage: state.storage, authentication: state.authentication,
        passwordRecovery: state.passwordRecovery, schema: state.schema,
        ...(Array.isArray(state.missing) && state.missing.length ? { missing: state.missing } : {}),
      }))
    // Identity: the running release must be the one we expect.
    const expected = sha || (options.sha === undefined ? localHead() : '')
    if (expected) {
      result.checks.identity = result.release === expected.slice(0, 7)
      if (!result.checks.identity)
        fail('wrong-deployment', 'Deployment reports release ' + (result.release || 'unknown') +
          ' but ' + expected.slice(0, 7) + ' was expected.')
    }
    const home = await read('/')
    const html = await home.text()
    result.checks.site = home.ok && /AI4BD/.test(html)
    if (!result.checks.site) fail('not-ready', 'Home page did not render the AI4BD application.')
    const robots = await read('/robots.txt')
    result.checks.robots = robots.ok && /^User-agent:/m.test(await robots.text())
    if (!result.checks.robots) fail('not-ready', 'robots.txt is unavailable.')
    if (options.forms) {
      const pages = ['/signup', '/login', '/student', '/teaching', '/business', '/admin', '/forgot-password']
      const forms = await Promise.all(pages.map(async (path) => {
        const r = await read(path)
        const body = await r.text()
        const recovery = path === '/forgot-password'
        const workspacePicker = path !== '/signup' || workspaces.every(({ key }) =>
          body.includes(`name="workspace" value="${key}" required`))
        const ok = r.ok && workspacePicker && (recovery
          ? body.includes('data-action="code"') && body.includes('data-action="verify"')
          : body.includes('data-action="' + (path === '/signup' ? 'register' : 'password') + '"') &&
            body.includes('type="password"') && !body.includes('data-action="code"') &&
            !body.includes('data-action="verify"')) &&
          !body.includes('Local practice mode') && !body.includes('Local verification code')
        if (!ok) fail('not-ready', path + ' form unavailable.')
        return ok
      }))
      result.checks.forms = forms.every(Boolean)
    }
  } catch (error) {
    fail('error', 'Could not reach the deployment: ' +
      (error instanceof DeploymentError ? error.message : (error.name || 'network error') + '.'))
  }
  result.ok = result.verdict === 'not-ready' && result.problems.length === 0
  if (result.ok) result.verdict = 'ready'
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2))
  if (args.error) {
    console.error(args.error)
    process.exitCode = 2
  } else {
    const result = await checkSite(fetch, args)
    console.log('Target:', result.origin, '· release', result.release || 'unknown')
    for (const [name, ok] of Object.entries(result.checks)) console.log(' ', ok ? 'PASS' : 'FAIL', name)
    for (const problem of result.problems) console.error(' ', problem)
    if (result.ok) console.log('Deployment verified: ready, storage connected, identity matches. Email codes are only used for password recovery.')
    process.exitCode = result.ok ? 0 : result.verdict === 'wrong-deployment' ? 3 : result.verdict === 'error' ? 2 : 1
  }
}
