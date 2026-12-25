import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localSupabaseKey, run } from './ci-e2e-prepare.mjs'
import { buildStamp } from './e2e-build.mjs'
import { packShards, parseShard, specFilter, specsFromListing } from './e2e-shards.mjs'

const workflow = readFileSync(join(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8')

describe('CI setup steps', () => {
  it('stops a stalled step, children included, instead of waiting forever', async () => {
    const started = Date.now()
    await expect(run('Stalled pull', 'sh', ['-c', 'sleep 30 & wait'], { limitSeconds: 1 }))
      .rejects.toThrow('stopped at the 1s limit')
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  it('stops waiting when a process outside its reach still holds the output open', async () => {
    // `set -m` puts the sleep in its own process group, like apt under sudo.
    const started = Date.now()
    await expect(run('Stalled apt', 'bash', ['-c', 'set -m; sleep 15 & wait'], { limitSeconds: 1 }))
      .rejects.toThrow('stopped at the 1s limit')
    expect(Date.now() - started).toBeLessThan(5_000)
  }, 20_000)
})

describe('e2e shards', () => {
  it('runs every spec exactly once and balances by duration', () => {
    const specs = [40, 30, 20, 20, 10, 0].map((seconds, index) => ({ file: `${index}.spec.ts`, seconds }))
    const shards = packShards(specs, 3)
    expect(shards.flatMap((shard) => shard.files).sort()).toEqual(specs.map((spec) => spec.file).sort())
    expect(shards.map((shard) => shard.seconds)).toEqual([40, 40, 40])
    expect(packShards([...specs].reverse(), 3)).toEqual(shards)
  })

  it('keeps specs that have no recorded timing', () => {
    const report = { suites: [
      { specs: [{ file: 'a.spec.ts', tests: [{}] }], suites: [{ specs: [{ file: 'a.spec.ts', tests: [{}] }] }] },
      { specs: [{ file: 'b.spec.ts', tests: [{}] }] },
    ] }
    expect(specsFromListing(report, { 'b.spec.ts': 7 })).toEqual([
      { file: 'a.spec.ts', seconds: 20 },
      { file: 'b.spec.ts', seconds: 7 },
    ])
  })

  it('anchors filters so one spec cannot select another', () => {
    const filter = new RegExp(specFilter('manual-routines.spec.ts'))
    expect(filter.test('/repo/e2e/manual-routines.spec.ts')).toBe(true)
    expect(filter.test('/repo/e2e/other-manual-routines.spec.ts')).toBe(false)
  })

  it('rejects impossible shards', () => {
    expect(parseShard('2/3')).toEqual({ index: 2, total: 3 })
    for (const value of ['0/3', '4/3', '1', '']) expect(() => parseShard(value)).toThrow()
  })

  it('lists a complete set of shards for every suite in the workflow', () => {
    const groups = new Map<string, { total: number; seen: number[] }>()
    for (const [, suite, project, shard] of workflow.matchAll(/\{ suite: ([\w-]+), project: ([\w-]+), shard: (\d+\/\d+)/g)) {
      const { index, total } = parseShard(shard)
      const group = groups.get(`${suite}:${project}`) ?? { total, seen: [] }
      expect(group.total).toBe(total)
      group.seen.push(index)
      groups.set(`${suite}:${project}`, group)
    }
    expect([...groups.keys()].sort()).toEqual([
      'main:android-chromium-proxy', 'main:desktop-chromium', 'main:mobile-webkit',
      'webgl-settle:desktop-chromium', 'webgl-settle:mobile-webkit',
      'webgl:calibration', 'webgl:desktop-chromium', 'webgl:mobile-webkit',
    ])
    for (const { total, seen } of groups.values()) {
      expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: total }, (_, index) => index + 1))
    }
  })

  it('reuses a build only for the stack it was made for', () => {
    const stack = { url: 'http://127.0.0.1:54321', anonKey: localSupabaseKey('anon') }
    expect(buildStamp({}, stack)).toBe(buildStamp({}, stack))
    expect(buildStamp({}, { ...stack, anonKey: 'other' })).not.toBe(buildStamp({}, stack))
    expect(buildStamp({ E2E_PORT: '3177' }, stack)).not.toBe(buildStamp({}, stack))
  })
})
