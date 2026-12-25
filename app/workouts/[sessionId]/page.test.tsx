// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  run: null as Record<string, unknown> | null,
  archivedAt: null as string | null,
}))

vi.mock('next/navigation', () => ({ notFound: vi.fn(), redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'practitioner-1' } } }) },
    from: (table: string) => {
      const data = table === 'workout_sessions'
        ? { id: 'session-1', assessment_id: 'assessment-1', client_id: 'client-1', program_snapshot: { items: [{ slug: 'a' }, { slug: 'b' }] } }
        : table === 'session_runs' ? state.run : { first_name: 'Sam', archived_at: state.archivedAt }
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data, error: null }),
      }
      return query
    },
  }),
}))
vi.mock('@/lib/clinical-content/database', () => ({
  serverClinicalContentAccessForPractitioner: async () => ({ surfaces: { workouts: true }, contentVersion: 'v1', inventorySha256: 'hash' }),
}))
vi.mock('@/lib/prototype/runtime', () => ({ operationForPractitioner: () => 'clinical' }))
vi.mock('@/lib/workout/operationSnapshot', () => ({ isSessionSnapshotForOperation: () => true }))
vi.mock('./player', () => ({ default: () => null }))

import WorkoutSessionPage from './page'

const items = [
  { slug: 'a', completed: true, skipped: false },
  { slug: 'b', completed: false, skipped: true },
]
const load = () => WorkoutSessionPage({ params: Promise.resolve({ sessionId: 'session-1' }) })

describe('authenticated workout session entry', () => {
  beforeEach(() => {
    state.run = null
    state.archivedAt = null
  })

  test('reopens a completed run past the last exercise with its stored results and revision', async () => {
    state.run = { current_item_index: 2, items, status: 'completed', revision: 7, total_duration_ms: 754000, workout_ratings: { id: 'rating-1' } }

    expect((await load()).props.resume).toEqual({ index: 2, items, revision: 7, completed: true, elapsedMs: 754000, rated: true })
  })

  test('resumes an unfinished run at its stored position', async () => {
    state.run = { current_item_index: 1, items, status: 'paused', revision: 3, total_duration_ms: null, workout_ratings: null }

    expect((await load()).props.resume).toEqual({ index: 1, items, revision: 3, completed: false, elapsedMs: 0, rated: false })
  })

  test('does not open the player for an archived client (QA-023)', async () => {
    state.archivedAt = '2026-12-01T00:00:00.000Z'

    const { container } = render(await load())
    expect(container.textContent).toContain('This client is archived.')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/workouts')
  })
})
