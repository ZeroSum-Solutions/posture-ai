import { beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  identity: vi.fn(),
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND') }),
  RoutineError: class extends Error {
    constructor(readonly code: string) { super(code) }
  },
}))

vi.mock('next/navigation', () => ({ notFound: mocks.notFound, redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({}) }))
vi.mock('@/lib/training/persistence/manual-reference-routine', () => ({
  readManualReferenceRoutine: mocks.read,
  ManualReferenceRoutineError: mocks.RoutineError,
}))
vi.mock('../manualPageIdentity', () => ({ loadManualRoutinePageIdentity: mocks.identity }))
vi.mock('../manualReferenceChoices', () => ({ manualReferenceChoices: () => [] }))
vi.mock('../ManualRoutineDetail', () => ({ default: () => null }))

import ManualRoutinePage from './page'

const routineId = '54000000-0000-4000-8000-000000000004'
const load = () => ManualRoutinePage({ params: Promise.resolve({ routineId }) })

describe('manual routine entry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.identity.mockResolvedValue({ kind: 'athlete', subjectId: 'subject-1', name: 'Your routines' })
    mocks.read.mockResolvedValue({ routine: { routineId } })
  })

  test('renders an existing routine', async () => {
    await expect(load()).resolves.toBeTruthy()
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(), routineId)
    expect(mocks.notFound).not.toHaveBeenCalled()
  })

  test('returns not found for a missing or foreign routine', async () => {
    mocks.read.mockResolvedValue(null)
    await expect(load()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('returns not found when the read is forbidden', async () => {
    mocks.read.mockRejectedValue(new mocks.RoutineError('manual_routine_forbidden'))
    await expect(load()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  test('leaves a transient read failure to the retrying client view', async () => {
    mocks.read.mockRejectedValue(new mocks.RoutineError('manual_routine_unavailable'))
    await expect(load()).resolves.toBeTruthy()
    expect(mocks.notFound).not.toHaveBeenCalled()
  })

  test('does not read a routine without a training identity', async () => {
    mocks.identity.mockResolvedValue({ kind: 'unavailable', code: 'training_actor_required' })
    await expect(load()).resolves.toBeTruthy()
    expect(mocks.read).not.toHaveBeenCalled()
  })
})
