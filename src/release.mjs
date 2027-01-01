// Release identity baked in by `npm run build` (src/release.generated.js).
// Vercel only guarantees VERCEL_GIT_COMMIT_SHA at build time, so the generated
// file is authoritative and the environment variable is a fallback.
import pkg from '../package.json' with { type: 'json' }

let baked = {}
try {
  baked = (await import('./release.generated.js')).release
} catch {
  /* not built yet: local development or a source checkout */
}
const sha = /^[a-f0-9]{7,40}$/.test(baked.sha || '')
  ? baked.sha
  : /^[a-f0-9]{40}$/.test(process.env.VERCEL_GIT_COMMIT_SHA || '')
    ? process.env.VERCEL_GIT_COMMIT_SHA
    : ''
export const release = Object.freeze({
  version: String(baked.version || pkg.version),
  sha,
  built: /^\d{4}-\d{2}-\d{2}T/.test(baked.built || '') ? baked.built : '',
})
export const schemaRevision = () => release.sha ? release.sha.slice(0, 7) : 'unreleased'
