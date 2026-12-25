import { describe, expect, test, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND') },
  redirect: () => { throw new Error('REDIRECT') },
}))
vi.mock('@/lib/auth/requirePractitioner', () => ({ practitionerGate: async () => null }))
vi.mock('@/lib/consent/record', () => ({ getConsentStatus: async () => null }))
vi.mock('./ClientDetailClient', () => ({ default: () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    const query = {
      select: () => query, eq: () => query, is: () => query, lte: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
    }
    return {
      auth: { getUser: async () => ({ data: { user: { id: 'p1' } } }) },
      from: () => query,
      rpc: async () => ({ data: '2026-07-03T00:00:00.000000+00:00', error: null }),
    }
  },
}))

import ClientDetailPage from './page'

describe('client detail page (QA-029)', () => {
  test.each(['20000000-0000-4000-8000-000000000001', 'abc'])('is not found for %s with no live owned row', async (id) => {
    await expect(ClientDetailPage({ params: Promise.resolve({ id }) })).rejects.toThrow('NOT_FOUND')
  })
})
