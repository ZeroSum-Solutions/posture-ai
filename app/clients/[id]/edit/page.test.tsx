import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  row: null as { id: string } | null,
  filters: [] as unknown[][],
}))

vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND') },
  redirect: () => { throw new Error('REDIRECT') },
}))
vi.mock('@/lib/auth/requirePractitioner', () => ({ practitionerGate: async () => null }))
vi.mock('./EditClientPageClient', () => ({ default: () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => { state.filters.push(args); return query },
      is: (...args: unknown[]) => { state.filters.push(args); return query },
      maybeSingle: async () => ({ data: state.row, error: null }),
    }
    return { auth: { getUser: async () => ({ data: { user: { id: 'p1' } } }) }, from: () => query }
  },
}))

import EditClientPage from './page'

const id = '20000000-0000-4000-8000-000000000001'
const render = (clientId: string) => EditClientPage({ params: Promise.resolve({ id: clientId }) })

describe('edit client page (QA-029)', () => {
  beforeEach(() => { state.row = { id }; state.filters.length = 0 })

  test('renders the form for an owned live client', async () => {
    await expect(render(id)).resolves.toBeTruthy()
    expect(state.filters).toEqual([['id', id], ['practitioner_id', 'p1'], ['archived_at', null], ['deleted_at', null]])
  })

  test('is not found for an archived, erased, foreign or missing client', async () => {
    state.row = null
    await expect(render(id)).rejects.toThrow('NOT_FOUND')
  })

  test('is not found for an id that is not a UUID', async () => {
    await expect(render('abc')).rejects.toThrow('NOT_FOUND')
  })
})
