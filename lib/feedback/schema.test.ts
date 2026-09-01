import { describe, expect, it } from 'vitest'
import { validateFeedbackSubmission, validateFeedbackTriage } from './schema'

const valid = {
  submission_id: '11111111-1111-4111-8111-111111111111',
  type: 'bug',
  severity: 'major',
  summary: 'Client list filter resets after navigation',
  details: 'Open the synthetic client list, choose Pending consent, open one record, and go back.',
  reproduction_steps: 'Clients → Pending consent → first synthetic client → Back',
  route: '/clients',
}

describe('validateFeedbackSubmission', () => {
  it('accepts a privacy-bounded bug report', () => {
    expect(validateFeedbackSubmission(valid)).toEqual({ ok: true, value: valid })
  })

  it.each([
    '/clients?token=secret',
    '/clients#private-state',
    'https://posture-ai.test/clients',
  ])('rejects a route that is not a path-only value: %s', (route) => {
    expect(validateFeedbackSubmission({ ...valid, route })).toMatchObject({ ok: false })
  })

  it.each([
    'Bearer abcdefghijklmnopqrstuvwxyz',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturevalue',
    'password=do-not-store-this',
    'totp secret JBSWY3DPEHPK3PXP',
  ])('rejects credential-like free text', (details) => {
    expect(validateFeedbackSubmission({ ...valid, details })).toMatchObject({
      ok: false,
      error: expect.stringContaining('credential'),
    })
  })

  it('rejects oversized or control-character content', () => {
    expect(validateFeedbackSubmission({ ...valid, details: 'a'.repeat(4001) })).toMatchObject({ ok: false })
    expect(validateFeedbackSubmission({ ...valid, summary: 'bad\u0000summary' })).toMatchObject({ ok: false })
  })
})

describe('validateFeedbackTriage', () => {
  it('accepts a bounded owner status transition', () => {
    expect(validateFeedbackTriage({
      id: '11111111-1111-4111-8111-111111111111',
      status: 'planned',
      priority: 'p1',
      triage_notes: 'Reproduced with the 30-client synthetic profile.',
    })).toMatchObject({ ok: true })
  })

  it('rejects credentials in triage notes', () => {
    expect(validateFeedbackTriage({
      id: '11111111-1111-4111-8111-111111111111',
      status: 'triaged',
      triage_notes: 'password=do-not-store-this',
    })).toMatchObject({ ok: false })
  })
})
