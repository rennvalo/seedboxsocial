#!/usr/bin/env node
// Network-safe naming check.
//
// Cafe / hotel / campus filters key on domain names, URL paths, page titles and
// meta descriptions. This script fails if a flagged word shows up in any of the
// public-facing surfaces we control:
//   - page <title> and <meta> tags
//   - client routes (React Router paths)
//   - API route paths
//   - built asset file names (when apps/web/dist exists)
//   - hostnames in the Caddyfile, coturn config and .env.example
//
// Run:  docker compose -f docker-compose.dev.yml run --rm --no-deps -v "$PWD:/repo" -w /repo api node scripts/check-naming.mjs
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.argv[2] || process.cwd()
const FLAGGED = /torrent|pirate|leech|tracker|warez/i
const problems = []

const read = p => readFileSync(join(ROOT, p), 'utf8')
const check = (where, value) => { if (FLAGGED.test(value)) problems.push(`${where}: "${value}"`) }

// 1. Title + meta
for (const f of ['apps/web/index.html', 'apps/web/dist/index.html']) {
  if (!existsSync(join(ROOT, f))) continue
  const html = read(f)
  for (const m of html.matchAll(/<title>([^<]*)<\/title>/g)) check(`${f} <title>`, m[1])
  for (const m of html.matchAll(/<meta[^>]+content="([^"]*)"/g)) check(`${f} <meta>`, m[1])
  for (const m of html.matchAll(/(?:src|href)="([^"]*)"/g)) check(`${f} asset url`, m[1])
}

// 2. Client routes
for (const m of read('apps/web/src/App.jsx').matchAll(/path="([^"]*)"/g)) check('client route', m[1])

// 3. API routes
for (const m of read('services/api/src/app.js').matchAll(/app\.(?:get|post|put|patch|delete|use)\('([^']*)'/g)) check('API route', m[1])
for (const m of read('apps/web/src/lib/api.js').matchAll(/['`](\/api\/[^'`]*)['`]/g)) check('API call', m[1])

// 4. Built asset names
const dist = join(ROOT, 'apps/web/dist')
if (existsSync(dist)) {
  const walk = dir => readdirSync(dir).flatMap(n => statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)])
  for (const f of walk(dist)) check('built asset', f.slice(dist.length))
}

// 5. Hostnames in deploy config
for (const f of ['deploy/caddy/Caddyfile', 'deploy/caddy/Caddyfile.tunnel', 'docker-compose.yml', 'deploy/coturn/turnserver.conf', '.env.example', 'deploy/edge/nginx.conf.template']) {
  if (!existsSync(join(ROOT, f))) continue
  for (const m of read(f).matchAll(/\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi)) check(`${f} host`, m[1])
  for (const m of read(f).matchAll(/^\s*([A-Z_]*DOMAIN[A-Z_]*)=(.*)$/gm)) check(`${f} ${m[1]}`, m[2])
}

if (problems.length) {
  console.error('✕ Network-safe naming check failed:\n  ' + problems.join('\n  '))
  process.exit(1)
}
console.log('✓ Network-safe naming check passed (titles, meta, routes, assets, hostnames).')
