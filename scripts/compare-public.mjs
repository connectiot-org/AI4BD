// Compares the public pages of two running instances of the application (for
// example the approved main branch and a feature branch) and reports every
// page whose rendered HTML or final status differs.
// Usage: node scripts/compare-public.mjs http://127.0.0.1:4602 http://127.0.0.1:4601
const [before, after] = process.argv.slice(2)
if (!before || !after) {
  console.error('Usage: node scripts/compare-public.mjs <before-origin> <after-origin>')
  process.exit(2)
}
const seeds = ['/', '/bn', '/about', '/programs', '/research', '/contact', '/learn', '/subscribe', '/search', '/privacy', '/terms', '/login', '/signup', '/portals', '/apply', '/robots.txt', '/sitemap.xml', '/health/ready', '/health/live', '/assets/site.css', '/assets/client.js']
const seen = new Set(), queue = [...seeds], results = []
const normalise = (html) => html
  // Release identifiers and per-request tokens legitimately differ between runs.
  .replace(/release=[a-f0-9]{7,}/g, 'release=')
  .replace(/"requestId":"[^"]+"/g, '"requestId":""')
  .replace(/<meta name="csrf"[^>]*>/g, '')
while (queue.length) {
  const path = queue.shift()
  if (seen.has(path)) continue
  seen.add(path)
  const [a, b] = await Promise.all([before, after].map((origin) => fetch(origin + path, { redirect: 'manual' })))
  const text = await Promise.all([a, b].map((r) => r.text()))
  // Follow internal links of the "before" instance to cover the whole public site.
  if ((a.headers.get('content-type') || '').includes('text/html'))
    for (const [, link] of text[0].matchAll(/href="(\/[^"#?]*)/g))
      if (!/^\/(assets|bn\/assets)\//.test(link) && !seen.has(link) && queue.length < 400) queue.push(link)
  const same = a.status === b.status && normalise(text[0]) === normalise(text[1])
  results.push({ path, status: a.status + '/' + b.status, same, size: [text[0].length, text[1].length] })
  if (!same && (a.headers.get('content-type') || '').includes('text/html')) {
    const lines = [normalise(text[0]).split('\n'), normalise(text[1]).split('\n')]
    const first = lines[0].findIndex((line, i) => line !== lines[1][i])
    results.at(-1).firstDifference = { line: first + 1, before: lines[0][first]?.slice(0, 200), after: lines[1][first]?.slice(0, 200) }
  }
}
const changed = results.filter((r) => !r.same)
console.log(`Compared ${results.length} paths. Identical: ${results.length - changed.length}. Different: ${changed.length}.`)
for (const r of changed) console.log(JSON.stringify(r))
process.exit(changed.length ? 1 : 0)
