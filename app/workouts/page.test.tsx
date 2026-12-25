// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WorkoutsPage from './page'
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/lib/supabase/server'
import { operationForPractitioner } from '@/lib/prototype/runtime'

const notFound = vi.hoisted(() => vi.fn(() => { throw new Error('not-found') }))
vi.mock('next/navigation', () => ({ notFound, redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(async () => ({ auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } } })) } })),
  createSupabaseServiceClient: vi.fn(),
}))
vi.mock('@/lib/auth/requirePractitioner', () => ({ practitionerAdmission: vi.fn(async () => ({ response: null })) }))
vi.mock('@/lib/clinical-content/database', () => ({ serverClinicalContentAccessForPractitioner: vi.fn(async () => ({ surfaces: { workouts: true }, contentVersion: 'v1' })) }))
vi.mock('@/lib/prototype/runtime', () => ({ operationForPractitioner: vi.fn() }))
const libraryProps = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }))
vi.mock('./WorkoutLibrary', () => ({ default: (props: Record<string, unknown>) => { libraryProps.current = props; return <div>Legacy workout library</div> } }))
vi.mock('@/lib/workout/operationSnapshot', () => ({ isSessionSnapshotForOperation: () => true }))
vi.mock('./_strength/TrainingProgramWorkspace', () => ({
  default: ({ assignmentId, sessionHrefBase, backHref }: { assignmentId: string; sessionHrefBase: string; backHref: string }) => <div data-testid="program-workspace">{assignmentId}:{sessionHrefBase}:{backHref}</div>,
}))

afterEach(cleanup)
beforeEach(() => vi.clearAllMocks())

describe('WorkoutsPage training program composition', () => {
  it('renders the practitioner program workspace without loading the legacy service-role library', async () => {
    render(await WorkoutsPage({ searchParams: Promise.resolve({ training_program_id: 'assignment-12' }) }))
    expect(screen.getByTestId('program-workspace').textContent).toBe('assignment-12:/workouts:/workouts')
    expect(createSupabaseServiceClient).not.toHaveBeenCalled()
  })

  it('rejects ambiguous program and session selections', async () => {
    await expect(WorkoutsPage({ searchParams: Promise.resolve({ training_program_id: 'assignment-12', training_session_id: 'session-1' }) })).rejects.toThrow('not-found')
    expect(notFound).toHaveBeenCalledTimes(1)
  })
})

const selected: Record<string, string> = {}

function query(table: string, data: unknown) {
  const builder: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => resolve({ data, error: null }),
  }
  builder.select = (columns: string) => { selected[table] = columns; return builder }
  for (const method of ['eq', 'is', 'order', 'limit', 'maybeSingle']) builder[method] = () => builder
  return builder
}

describe('WorkoutsPage archived clients', () => {
  const archived = { first_name: 'Arch', last_name: 'Ived', deleted_at: null, archived_at: '2026-12-01T00:00:00Z' }
  const session = (id: string, share: Record<string, unknown> = {}) => ({
    id, assessment_id: 'a', client_id: 'c', name: id, clients: archived,
    status: 'active', session_token_hash: null, revoked_at: null, expires_at: null, ...share,
  })
  const future = '2999-01-01T00:00:00Z'

  async function load(rows: unknown[]) {
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
      rpc: async () => ({ data: [], error: null }),
    } as never)
    vi.mocked(createSupabaseServiceClient).mockReturnValue({
      from: (table: string) => query(table, table === 'workout_sessions' ? rows
        : table === 'assessments' ? { id: 'a', client_id: 'c', capability: 'standard', practitioner_approved: true, clients: archived }
          : []),
    } as never)
    vi.mocked(operationForPractitioner).mockReturnValue({ mode: 'prototype' } as never)
    render(await WorkoutsPage({ searchParams: Promise.resolve({ assessment_id: 'a' }) }))
    return libraryProps.current!
  }

  it('lists an archived client only for a live share, as revoke-only, without the token hash', async () => {
    const live = { session_token_hash: 'secret-hash', expires_at: future }
    const props = await load([
      session('none'),
      session('expired', { ...live, expires_at: '2000-01-01T00:00:00Z' }),
      session('revoked', { ...live, revoked_at: '2026-12-02T00:00:00Z' }),
      session('inactive', { ...live, status: 'completed' }),
      session('live', live),
      { ...session('current'), clients: { ...archived, archived_at: null } },
    ])
    expect((props.initialLibrary as Array<{ id: string; revokeOnly?: boolean }>).map((entry) => [entry.id, entry.revokeOnly ?? false]))
      .toEqual([['live', true], ['current', false]])
    expect(JSON.stringify(props)).not.toMatch(/secret-hash|session_token_hash/)
    // The rows above are only real if the queries ask for these columns.
    expect(selected.workout_sessions.replace(/[\w!]+\([^)]*\)/g, '').split(/[\s,]+/)).toEqual(expect.arrayContaining(['status', 'session_token_hash', 'revoked_at', 'expires_at']))
    expect(selected.workout_sessions).toMatch(/clients!inner\([^)]*\barchived_at\b/)
    expect(selected.assessments).toMatch(/clients!inner\([^)]*\barchived_at\b/)
  })

  it('does not seed the builder from an archived client assessment', async () => {
    expect((await load([])).seed).toBeNull()
  })
})
