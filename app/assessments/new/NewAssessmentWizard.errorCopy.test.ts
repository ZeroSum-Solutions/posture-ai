import { describe, expect, it } from 'vitest'
import { errorCopy, UserFacingError } from './userFacingError'
import { saveCaptureImages } from './saveCaptureImages'
import { emptySlot } from './types'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const wizard = readFileSync(join(__dirname, 'NewAssessmentWizard.tsx'), 'utf8')

describe('wizard error copy (QA-031)', () => {
  it('shows application copy and replaces runtime errors', () => {
    expect(errorCopy(new UserFacingError('Retake that view.'), 'Try again.')).toBe('Retake that view.')
    expect(errorCopy(new TypeError('Failed to fetch'), 'Try again.')).toBe('Try again.')
    expect(errorCopy(new SyntaxError('Unexpected token <'), 'Try again.')).toBe('Try again.')
  })

  it('keeps the photo guidance from capture saving as application copy', async () => {
    const captures = {
      front: { ...emptySlot(), rawRepresentativeUrl: 'https://example.invalid/a.jpg' },
      'side-left': emptySlot(), 'side-right': emptySlot(), back: emptySlot(),
    }
    await expect(saveCaptureImages({ assessmentId: 'a', captures, signal: new AbortController().signal }))
      .rejects.toBeInstanceOf(UserFacingError)
  })

  it('never prints a caught runtime message or parses an error body unguarded', () => {
    expect(wizard).not.toMatch(/setProcessingError\(err instanceof Error/)
    expect(wizard).not.toMatch(/setAgeGateError\(caught instanceof Error/)
    expect(wizard).not.toContain('await response.json()\n')
  })
})
