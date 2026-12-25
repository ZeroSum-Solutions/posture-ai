import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { guardReply } from './agent.server'

const context = { aliases: new Map() } as unknown as Parameters<typeof guardReply>[1]

describe('guardReply', () => {
  it.each([
    ['<b>Two</b> scans are recorded.', 'Two scans are recorded.'],
    ['Two <scr<b>ipt>scans</scr</b>ipt> are recorded.', 'Two'],
    ['<<script>script>Two scans', 'Two scans'],
  ])('leaves no markup in %j', (raw, expected) => {
    const reply = guardReply(raw, context)
    expect(reply).toContain(expected)
    expect(reply).not.toMatch(/[<>]/)
  })
})
