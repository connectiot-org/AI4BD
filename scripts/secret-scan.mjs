// Dependency-free secret detection for the repository. Fails (exit 1) when a
// tracked or new file contains something that looks like a live credential.
// Findings print the rule and location, never the matched value.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'

const rules = [
  ['private-key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g],
  ['database-url-with-password', /\bpostgres(?:ql)?:\/\/[^\s/:@]+:([^\s/@]+)@[^\s)]+/gi],
  ['resend-key', /\bre_[A-Za-z0-9_]{24,}\b/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  // Assigned settings: only obviously non-live values are acceptable in source.
  ['assigned-setting', /\b(DATABASE_URL|CRON_SECRET|RESEND_API_KEY|AI4BD_AI_KEY|NEON_AUTH_BASE_URL)\b\s*[:=]\s*['"`]([^'"`\n]{8,})['"`]/g],
]
// Values that are clearly placeholders never fail the scan.
const placeholder = /test|example|mock|fake|placeholder|dummy|your-|<|\$\{|process\.env/i
const skipDirs = /^(node_modules|dist|\.git|\.data|\.vercel)\//
const skipFiles = /^(package-lock\.json|\.env\.example|.*\.woff2|.*\.jpg|.*\.svg)$/
const binary = new Set(['.png', '.jpg', '.jpeg', '.woff2', '.gif', '.ico', '.pdf'])

export function scanText(text) {
  const hits = []
  for (const [rule, pattern] of rules) {
    for (const match of text.matchAll(pattern)) {
      if (rule === 'assigned-setting' && placeholder.test(match[2])) continue
      if (rule === 'database-url-with-password' && placeholder.test(match[1])) continue
      const line = text.slice(0, match.index).split('\n').length
      hits.push({ rule, line })
    }
  }
  return hits
}
// Git metadata lists exactly what would be committed. Outside a checkout
// (a ZIP download, an exported tree) scan the working tree instead of crashing.
export function listFiles(cwd = process.cwd()) {
  const run = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    const tracked = run(['ls-files']).split('\n')
    const untracked = run(['ls-files', '--others', '--exclude-standard']).split('\n')
    return [...new Set([...tracked, ...untracked])].filter(Boolean)
  } catch (error) {
    if (!/not a git repository/.test(String(error.stderr))) throw error
    return walk(cwd, '')
  }
}
function walk(root, relative) {
  const out = []
  for (const entry of readdirSync(new URL(relative || '.', pathToFileURL(root + '/')), { withFileTypes: true })) {
    const file = relative + entry.name
    if (skipDirs.test(file + '/') || file === '.git') continue
    if (entry.isDirectory()) out.push(...walk(root, file + '/'))
    else if (entry.isFile()) out.push(file)
  }
  return out
}
export function scanRepository(cwd = process.cwd()) {
  const findings = []
  for (const file of listFiles(cwd)) {
    if (skipDirs.test(file) || skipFiles.test(file) || binary.has(extname(file).toLowerCase())) continue
    let text
    try {
      if (statSync(new URL(file, pathToFileURL(cwd + '/'))).size > 2_000_000) continue
      text = readFileSync(new URL(file, pathToFileURL(cwd + '/')), 'utf8')
    } catch { continue }
    if (text.includes('\0')) continue
    for (const hit of scanText(text)) findings.push({ file, ...hit })
  }
  return findings
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const findings = scanRepository()
  for (const f of findings) console.error(`SECRET? ${f.rule} at ${f.file}:${f.line}`)
  console.log(findings.length ? `${findings.length} potential secret(s) found.` : 'No secrets detected in tracked or new files.')
  process.exitCode = findings.length ? 1 : 0
}
