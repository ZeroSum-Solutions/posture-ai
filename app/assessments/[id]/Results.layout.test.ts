import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// jsdom does no layout, so pin the rules that let the header reflow at 320px and 200% text.
const css = readFileSync(join(__dirname, 'Results.module.css'), 'utf8')
const rule = (selector: string) => new RegExp(`(?:^|\\n)\\${selector} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''

describe('results header reflow (QA-027)', () => {
  it('lets the top bar and capture badge wrap', () => {
    expect(rule('.topBar')).toContain('flex-wrap: wrap')
    expect(rule('.captureBadge')).not.toContain('flex-shrink: 0')
  })

  it('keeps the why button in flow', () => {
    expect(rule('.whyButton')).not.toContain('position: absolute')
    expect(rule('.whyButton')).toContain('margin-left: auto')
  })
})
