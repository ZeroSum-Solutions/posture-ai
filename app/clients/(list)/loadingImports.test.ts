import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The '@/components/ui' barrel pulls client components into a route's loading
// segment; import the server-safe Skeleton module directly (QA-025).
describe('practitioner loading boundaries', () => {
  it.each(['app/clients/(list)/loading.tsx', 'app/dashboard/loading.tsx'])('%s skips the ui barrel', (file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8')
    expect(source).not.toMatch(/from ['"]@\/components\/ui['"]/)
    expect(source).toMatch(/from ['"]@\/components\/ui\/Skeleton['"]/)
  })
})
