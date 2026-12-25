#!/usr/bin/env node
// Splits one Playwright project across CI runners by measured spec duration.
//
//   node scripts/e2e-shards.mjs <project> <index>/<total>
//
// Every shard lists the same specs and packs them the same way, so the shards
// are an exact partition: a spec without a recorded timing still runs, with a
// default weight. Specs stay whole because each one owns ordered state.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SECONDS_PER_UNTIMED_TEST = 10

/** Longest first onto the lightest shard. Deterministic for a given input. */
export function packShards(specs, total) {
  if (!Number.isInteger(total) || total < 1) throw new Error('Shard total must be a positive integer')
  const shards = Array.from({ length: total }, () => ({ seconds: 0, files: [] }))
  const ordered = [...specs].sort((a, b) => b.seconds - a.seconds || a.file.localeCompare(b.file))
  for (const spec of ordered) {
    const lightest = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best))
    lightest.files.push(spec.file)
    lightest.seconds += spec.seconds
  }
  return shards
}

/** Weighs each spec file in a `playwright test --list --reporter=json` report. */
export function specsFromListing(report, timings = {}) {
  const counts = new Map()
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      counts.set(spec.file, (counts.get(spec.file) ?? 0) + (spec.tests?.length ?? 0))
    }
    for (const child of suite.suites ?? []) visit(child)
  }
  for (const suite of report.suites ?? []) visit(suite)
  return [...counts].map(([file, tests]) => ({
    file,
    seconds: timings[file] ?? tests * SECONDS_PER_UNTIMED_TEST,
  }))
}

export function parseShard(value) {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value ?? '')
  const [index, total] = match ? [Number(match[1]), Number(match[2])] : [0, 0]
  if (!match || index > total) throw new Error(`Expected <index>/<total>, received ${value}`)
  return { index, total }
}

/** Playwright file filters are regular expressions matched against the full path. */
export function specFilter(file) {
  return `/${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`
}

function main() {
  const [project, shard] = process.argv.slice(2)
  if (!project) throw new Error('Usage: node scripts/e2e-shards.mjs <project> <index>/<total>')
  const { index, total } = parseShard(shard)
  const report = JSON.parse(execFileSync(
    'npx',
    ['playwright', 'test', '--list', '--reporter=json', '--no-deps', `--project=${project}`],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  ))
  const timings = JSON.parse(readFileSync(path.join(ROOT, 'e2e/shard-timings.json'), 'utf8'))
  const specs = specsFromListing(report, timings[project])
  if (specs.length < total) throw new Error(`${project} has ${specs.length} specs, fewer than ${total} shards`)
  const { files, seconds } = packShards(specs, total)[index - 1]
  process.stdout.write(`${project} shard ${index}/${total}: ${files.length} of ${specs.length} specs, about ${Math.round(seconds)}s\n`)
  const result = spawnSync(
    process.execPath,
    ['scripts/run-e2e.mjs', `--project=${project}`, ...files.map(specFilter)],
    { cwd: ROOT, stdio: 'inherit' },
  )
  process.exit(result.status ?? 1)
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main()
