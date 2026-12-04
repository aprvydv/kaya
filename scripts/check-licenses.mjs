#!/usr/bin/env node
// Fails if any npm or Cargo dependency is under a licence outside the allow-list.
// Usage (repo root): node scripts/check-licenses.mjs
// Cargo metadata is read with `cargo metadata --locked`, so Rust must be installed.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const ALLOWED = new Set([
  'MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Zlib',
  'Unicode-3.0', 'Unlicense', 'CC0-1.0', 'BlueOak-1.0.0',
  // Data/docs licences used by build tooling only (caniuse-lite, argparse).
  'CC-BY-4.0', 'Python-2.0',
])

/** True if an SPDX-ish expression is satisfiable with allowed licences. */
function allowed(expr) {
  if (!expr) return false
  const clean = expr.replace(/[()]/g, '').trim()
  // "A OR B" (and legacy "A/B"): any allowed option is enough.
  const options = clean.split(/\s+OR\s+|\//)
  return options.some(opt => opt.split(/\s+AND\s+/).every(id => ALLOWED.has(id.trim())))
}

const problems = []
const lock = JSON.parse(readFileSync(new URL('../apps/desktop/package-lock.json', import.meta.url), 'utf8'))
let npmCount = 0
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (!path) continue
  npmCount++
  if (!allowed(pkg.license)) problems.push(`npm  ${path.replace(/^.*node_modules\//, '')}@${pkg.version}: ${pkg.license ?? 'no licence field'}`)
}

const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked'],
  { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
for (const pkg of metadata.packages) {
  if (!allowed(pkg.license)) problems.push(`cargo ${pkg.name}@${pkg.version}: ${pkg.license ?? 'no licence field'}`)
}

console.log(`Checked ${npmCount} npm and ${metadata.packages.length} Cargo packages.`)
if (problems.length) {
  console.error(`Disallowed or missing licences:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
