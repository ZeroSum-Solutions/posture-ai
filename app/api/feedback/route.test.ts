import { beforeEach, describe, expect, it, vi } from 'vitest'

let currentUser: { id: string } | null = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
let inserted: Record<string, unknown> | null = null
let gateResponse: Response | null = null
let updated: Record<string, unknown> | null = null

const feedbackRows = [{
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  type: 'bug',
  severity: 'major',
  summary: 'Filter resets',
  status: 'new',
  route: '/clients',
  created_at: '2026-09-01T18:00:00Z',
}]

const supabase = {
  auth: { getUser: vi.fn(async () => ({ data: { user: currentUser }, error: null })) },
  from: vi.fn((table: string) => {
    expect(table).toBe('product_feedback')
    return {
      upsert: (value: Record<string, unknown>) => {
        inserted = value
        return {
          select: () => ({
            single: async () => ({ data: { id: feedbackRows[0].id, created_at: feedbackRows[0].created_at }, error: null }),
          }),
        }
      },
      select: () => ({
        order: () => ({ limit: async () => ({ data: feedbackRows, error: null }) }),
      }),
      update: (value: Record<string, unknown>) => {
        updated = value
        return {
          eq: () => ({
            select: () => ({
              single: async () => ({ data: { id: feedbackRows[0].id, status: value.status, priority: value.priority ?? null }, error: null }),
            }),
          }),
        }
      },
    }
  }),
}

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => supabase,
  createSupabaseServiceClient: () => ({}),
}))
vi.mock('@/lib/auth/requirePractitioner', () => ({
  practitionerGate: async () => gateResponse,
}))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimitStrict: async () => true }))
vi.mock('@/lib/log', () => ({ logEvent: vi.fn(), hashUser: () => 'user-hash' }))

import { GET, PATCH, POST } from './route'

const valid = {
  submission_id: '11111111-1111-4111-8111-111111111111',
  type: 'bug',
  severity: 'major',
  summary: 'Client list filter resets after navigation',
  details: 'Open the synthetic client list, choose Pending consent, open one record, and go back.',
  reproduction_steps: 'Clients → Pending consent → first synthetic client → Back',
  route: '/clients',
}

describe('/api/feedback', () => {
  beforeEach(() => {
    currentUser = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
    gateResponse = null
    inserted = null
    updated = null
    vi.stubEnv('POSTURE_DEPLOYMENT_TIER', 'local_synthetic')
    vi.stubEnv('VERCEL_ENV', 'development')
    vi.stubEnv('POSTURE_TEST_MODE_ENABLED', '1')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://127.0.0.1:3000')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://127.0.0.1:3000')
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'c'.repeat(40))
  })

  it('binds identity, build, and environment on a valid idempotent submission', async () => {
    const response = await POST(new Request('http://localhost/api/feedback', {
      method: 'POST',
      body: JSON.stringify(valid),
    }))

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      ok: true,
      receipt_id: feedbackRows[0].id,
      created_at: feedbackRows[0].created_at,
    })
    expect(inserted).toMatchObject({
      practitioner_id: currentUser!.id,
      submission_id: valid.submission_id,
      route: '/clients',
      environment: 'local_synthetic',
      app_commit: 'c'.repeat(40),
      status: 'new',
    })
  })

  it('rejects credential-like feedback before writing', async () => {
    const response = await POST(new Request('http://localhost/api/feedback', {
      method: 'POST',
      body: JSON.stringify({ ...valid, details: 'password=do-not-store-this' }),
    }))
    expect(response.status).toBe(422)
    expect(inserted).toBeNull()
  })

  it('requires authentication and admission', async () => {
    currentUser = null
    expect((await POST(new Request('http://localhost/api/feedback', { method: 'POST', body: '{}' }))).status).toBe(401)
    currentUser = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
    gateResponse = new Response('{}', { status: 403 })
    expect((await GET()).status).toBe(403)
  })

  it('lists only the caller-visible feedback queue', async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ feedback: feedbackRows })
  })

  it('updates an owned feedback item through the authenticated RLS path', async () => {
    const response = await PATCH(new Request('http://localhost/api/feedback', {
      method: 'PATCH',
      body: JSON.stringify({ id: feedbackRows[0].id, status: 'planned', priority: 'p1' }),
    }))
    expect(response.status).toBe(200)
    expect(updated).toMatchObject({ status: 'planned', priority: 'p1' })
  })
})
