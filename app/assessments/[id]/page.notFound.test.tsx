import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  complete: true,
  user: { id: 'practitioner-1' } as { id: string } | null,
  result: { data: null, error: { code: 'PGRST116' } } as { data: unknown; error: { code: string } | null },
  eq: vi.fn(),
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND') }),
}))

vi.mock('next/navigation', () => ({ notFound: state.notFound }))
vi.mock('@/lib/clinical-content/current-practitioner', () => ({
  currentPractitionerClinicalContentAccess: async () => ({}),
}))
vi.mock('@/lib/clinical-content/surfaces', () => ({ hasCompleteClinicalSurfaces: () => state.complete }))
vi.mock('@/lib/auth/requirePractitioner', () => ({ practitionerGate: async () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => { state.eq(...args); return query },
      single: async () => state.result,
    }
    return { auth: { getUser: async () => ({ data: { user: state.user } }) }, from: () => query }
  },
}))
vi.mock('./loadAssessmentResults', () => ({ loadAssessmentResults: vi.fn() }))
vi.mock('./LazyAssessmentOnlyResults', () => ({ default: () => null }))
vi.mock('./ClinicalAssessmentResults', () => ({ default: () => null }))

import AssessmentResultsPage from './page'

const ID = '11111111-1111-4111-8111-111111111111'
const open = (id: string) => AssessmentResultsPage({ params: Promise.resolve({ id }) })

describe('a foreign or missing assessment page (QA-029)', () => {
  beforeEach(() => {
    state.complete = true
    state.result = { data: null, error: { code: 'PGRST116' } }
    state.eq.mockClear()
    state.notFound.mockClear()
  })

  test.each([true, false])('is a real not-found, clinical surfaces %s', async (complete) => {
    state.complete = complete
    await expect(open(ID)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(state.eq).toHaveBeenCalledWith('practitioner_id', 'practitioner-1')
  })

  test('treats a malformed id as not found', async () => {
    await expect(open('not-a-uuid')).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('does not turn a server error into not found', async () => {
    state.result = { data: null, error: { code: '08006' } }
    await expect(open(ID)).resolves.toBeTruthy()
    expect(state.notFound).not.toHaveBeenCalled()
  })
})
