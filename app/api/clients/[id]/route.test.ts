import { beforeEach, describe, expect, test, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({
  user: { id: '10000000-0000-4000-8000-000000000001' } as { id: string } | null,
  rpc: vi.fn(),
  clientResult: { data: null, error: null } as { data: unknown; error: unknown },
  clientQueryCalls: [] as Array<{ method: string; args: unknown[] }>,
  drain: vi.fn(),
  logEvent: vi.fn(),
  after: vi.fn(),
}))

vi.mock('next/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/server')>(),
  after: state.after,
}))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const query: any = {}
    for (const method of ['select', 'eq', 'is']) {
      query[method] = (...args: unknown[]) => {
        state.clientQueryCalls.push({ method, args })
        return query
      }
    }
    query.maybeSingle = async () => state.clientResult
    return {
      auth: { getUser: async () => ({ data: { user: state.user } }) },
      from: () => query,
    }
  },
  createSupabaseServiceClient: () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const write: any = {}
    for (const method of ['select', 'eq', 'is', 'update']) write[method] = () => write
    write.maybeSingle = async () => ({ data: { deleted_at: null }, error: null })
    write.single = async () => ({ data: { id: 'client' }, error: null })
    return { rpc: state.rpc, from: () => write }
  },
}))
vi.mock('@/lib/auth/requirePractitioner', () => ({ practitionerGate: async () => null }))
vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: async () => true,
  enforceRateLimitStrict: async () => true,
}))
vi.mock('@/lib/privacy/storageDeletion', () => ({ drainStorageDeletionOutbox: state.drain }))
vi.mock('@/lib/log', () => ({
  hashUser: () => 'user-hash',
  hashResource: () => 'client-hash',
  logEvent: state.logEvent,
}))

import { DELETE, GET, PATCH } from './route'

const clientId = '20000000-0000-4000-8000-000000000001'

function request(body: Record<string, unknown>) {
  return new NextRequest(`http://localhost/api/clients/${clientId}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function invoke(body: Record<string, unknown>) {
  return DELETE(request(body), { params: Promise.resolve({ id: clientId }) })
}

describe('DELETE /api/clients/[id]', () => {
  beforeEach(() => {
    state.user = { id: '10000000-0000-4000-8000-000000000001' }
    state.rpc.mockReset().mockResolvedValue({
      data: {
        status: 'database_erased',
        receipt_id: '30000000-0000-4000-8000-000000000001',
        assessments_purged: 2,
        captures_purged: 8,
        storage_objects_enqueued: 0,
        external_deletion_status: 'complete',
      },
      error: null,
    })
    state.drain.mockReset().mockResolvedValue({ claimed: 0, completed: 0, pending: 0 })
    state.logEvent.mockReset()
    state.clientResult = { data: null, error: null }
    state.clientQueryCalls.length = 0
  })

  test('rejects free-text erasure reasons before mutation', async () => {
    const response = await invoke({ reason: 'contains client details' })

    expect(response.status).toBe(422)
    expect(state.rpc).not.toHaveBeenCalled()
  })

  test('returns success only after the transactional database phase commits', async () => {
    const response = await invoke({ reason_code: 'subject_request' })

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      status: 'erased',
      external_deletion_status: 'complete',
      assessments_purged: 2,
      captures_purged: 8,
    })
    expect(state.rpc).toHaveBeenCalledWith('erase_client_transactional', expect.objectContaining({
      p_client_id: clientId,
      p_reason_code: 'subject_request',
    }))
  })

  test('reports committed database erasure with visible pending external cleanup', async () => {
    state.rpc.mockResolvedValueOnce({
      data: {
        status: 'database_erased',
        receipt_id: '30000000-0000-4000-8000-000000000001',
        assessments_purged: 1,
        captures_purged: 4,
        storage_objects_enqueued: 1,
        external_deletion_status: 'pending',
      },
      error: null,
    })
    state.drain.mockResolvedValueOnce({ claimed: 1, completed: 0, pending: 1, receiptStatus: 'pending' })

    const response = await invoke({ reason_code: 'subject_request' })

    expect(response.status).toBe(202)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      status: 'erased',
      external_deletion_status: 'pending',
    })
    expect(state.drain).toHaveBeenCalledWith(expect.anything(), {
      receiptId: '30000000-0000-4000-8000-000000000001',
    })
  })

  test('reports complete when a replay drains only the final job from a larger receipt', async () => {
    state.rpc.mockResolvedValueOnce({
      data: {
        status: 'already_erased',
        receipt_id: '30000000-0000-4000-8000-000000000001',
        assessments_purged: 2,
        captures_purged: 8,
        storage_objects_enqueued: 3,
        external_deletion_status: 'pending',
      },
      error: null,
    })
    state.drain.mockResolvedValueOnce({ claimed: 1, completed: 1, pending: 0, receiptStatus: 'complete' })

    const response = await invoke({ reason_code: 'subject_request' })

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      status: 'already_erased',
      external_deletion_status: 'complete',
      storage_objects_enqueued: 3,
    })
  })

  test('returns the stable receipt on a repeated erasure request', async () => {
    state.rpc.mockResolvedValueOnce({
      data: {
        status: 'already_erased',
        receipt_id: '30000000-0000-4000-8000-000000000001',
        assessments_purged: 2,
        captures_purged: 8,
        storage_objects_enqueued: 0,
        external_deletion_status: 'complete',
      },
      error: null,
    })

    const response = await invoke({ reason_code: 'subject_request' })

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ status: 'already_erased' })
  })

  test('does not imply partial success when the transaction fails', async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: { message: 'injected failure after step' } })

    const response = await invoke({ reason_code: 'subject_request' })

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: 'Could not complete database erasure. No erasure was committed.',
    })
    expect(state.drain).not.toHaveBeenCalled()
    expect(JSON.stringify(state.logEvent.mock.calls)).not.toContain('injected failure')
  })

  test('denies unauthenticated erasure before mutation', async () => {
    state.user = null

    const response = await invoke({ reason_code: 'subject_request' })

    expect(response.status).toBe(401)
    expect(state.rpc).not.toHaveBeenCalled()
  })
})

describe('GET /api/clients/[id]', () => {
  beforeEach(() => {
    state.user = { id: '10000000-0000-4000-8000-000000000001' }
    state.clientResult = {
      data: {
        id: clientId,
        first_name: 'Deep',
        last_name: 'Link',
        date_of_birth: '1990-01-01',
        sex_at_birth: 'female',
        height_cm: 168,
        weight_kg: 64,
        notes: 'Fixture note',
        consent_recorded_at: '2026-07-21T00:00:00.000Z',
        created_at: '2026-07-22T00:00:00.000Z',
      },
      error: null,
    }
    state.clientQueryCalls.length = 0
    state.logEvent.mockReset()
  })

  test('returns the complete active owned client needed by picker and detail views', async () => {
    const response = await GET(new NextRequest(`http://localhost/api/clients/${clientId}`), {
      params: Promise.resolve({ id: clientId }),
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    await expect(response.json()).resolves.toMatchObject({
      client: {
        id: clientId,
        first_name: 'Deep',
        last_name: 'Link',
        sex_at_birth: 'female',
        height_cm: 168,
        weight_kg: 64,
        notes: 'Fixture note',
        consent_recorded_at: '2026-07-21T00:00:00.000Z',
      },
    })
    expect(state.clientQueryCalls).toContainEqual({
      method: 'select',
      args: ['id, first_name, last_name, date_of_birth, sex_at_birth, height_cm, weight_kg, notes, consent_recorded_at, created_at'],
    })
    expect(state.clientQueryCalls).toContainEqual({ method: 'eq', args: ['practitioner_id', state.user?.id] })
    expect(state.clientQueryCalls).toContainEqual({ method: 'is', args: ['archived_at', null] })
    expect(state.clientQueryCalls).toContainEqual({ method: 'is', args: ['deleted_at', null] })
  })

  test('returns 404 rather than exposing an absent, archived, deleted, or foreign client', async () => {
    state.clientResult = { data: null, error: null }
    const response = await GET(new NextRequest(`http://localhost/api/clients/${clientId}`), {
      params: Promise.resolve({ id: clientId }),
    })
    expect(response.status).toBe(404)
  })

  test('does not disguise a database failure as not found', async () => {
    state.clientResult = { data: null, error: { code: '08006', message: 'connection failure' } }
    const response = await GET(new NextRequest(`http://localhost/api/clients/${clientId}`), {
      params: Promise.resolve({ id: clientId }),
    })
    expect(response.status).toBe(500)
    expect(JSON.stringify(state.logEvent.mock.calls)).not.toContain('connection failure')
  })
})

describe('PATCH /api/clients/[id] field validation (QA-024)', () => {
  const patch = (body: unknown) => PATCH(new NextRequest(`http://localhost/api/clients/${clientId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: clientId }) })

  test.each([
    ['date_of_birth', '2999-99-99'],
    ['date_of_birth', 'not-a-date'],
    ['date_of_birth', '2999-01-01'],
    ['date_of_birth', '1990-02-30'],
    ['date_of_birth', '1899-12-31'],
    ['archived_at', 'x'],
    ['archived_at', 'infinity'],
  ])('rejects %s %s with 400', async (field, value) => {
    state.user = { id: '10000000-0000-4000-8000-000000000001' }
    const response = await patch({ [field]: value })
    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain(field)
  })

  test('rejects a null JSON body with 400', async () => {
    state.user = { id: '10000000-0000-4000-8000-000000000001' }
    expect((await patch(null)).status).toBe(400)
  })

  test.each([
    { date_of_birth: '1990-05-15' },
    { date_of_birth: '' },
    { archived_at: new Date().toISOString() },
    { archived_at: null },
  ])('accepts %o', async (body) => {
    state.user = { id: '10000000-0000-4000-8000-000000000001' }
    expect((await patch(body)).status).toBe(200)
  })
})

describe('DELETE /api/clients/[id] with slow storage (QA-037)', () => {
  test('answers 202 pending and leaves the one drain running after the response', async () => {
    vi.useFakeTimers()
    try {
      state.user = { id: '10000000-0000-4000-8000-000000000001' }
      state.rpc.mockReset().mockResolvedValue({
        data: { status: 'database_erased', receipt_id: '30000000-0000-4000-8000-000000000001', external_deletion_status: 'pending' },
        error: null,
      })
      state.drain.mockReset().mockReturnValue(new Promise(() => {}))
      state.after.mockReset()

      let response: Response | undefined
      void invoke({ reason_code: 'subject_request' }).then((value) => { response = value })
      await vi.advanceTimersByTimeAsync(10_000)

      expect(response?.status).toBe(202)
      expect((await response!.json()).external_deletion_status).toBe('pending')
      expect(state.drain).toHaveBeenCalledTimes(1)
      expect(state.after).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('answers 202 pending when the drain rejects', async () => {
    state.user = { id: '10000000-0000-4000-8000-000000000001' }
    state.rpc.mockReset().mockResolvedValue({
      data: { status: 'database_erased', receipt_id: '30000000-0000-4000-8000-000000000001', external_deletion_status: 'pending' },
      error: null,
    })
    state.drain.mockReset().mockRejectedValue(new Error('storage down'))

    expect((await invoke({ reason_code: 'subject_request' })).status).toBe(202)
  })
})
