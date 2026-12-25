import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A loading.tsx in app/clients/ also wraps [id], so a missing client would
// already be streaming with HTTP 200 by the time notFound() runs (QA-029).
describe('client directory route group', () => {
  const clients = join(process.cwd(), 'app/clients')

  it('keeps the directory loading boundary away from the [id] segment', () => {
    expect(existsSync(join(clients, 'loading.tsx'))).toBe(false)
    expect(existsSync(join(clients, '(list)/loading.tsx'))).toBe(true)
    expect(existsSync(join(clients, '(list)/page.tsx'))).toBe(true)
  })
})
