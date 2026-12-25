import { beforeEach, describe, expect, test, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  drain: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServiceClient: () => ({ rpc: state.rpc }),
}))
vi.mock('@/lib/privacy/storageDeletion', () => ({ drainStorageDeletionOutbox: state.drain }))

import { GET } from './route'

describe('GET /api/internal/privacy-maintenance', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'fixture-cron-secret'
    state.rpc.mockReset().mockImplementation(async (name: string) => name === 'reconcile_legacy_client_erasures'
      ? { data: { clients_reconciled: 0 }, error: null }
      : { data: { policies_run: 0, rows_deleted: 0 }, error: null })
    state.drain.mockReset().mockResolvedValue({ claimed: 0, completed: 0, pending: 0 })
  })

  test('fails closed when the scheduler secret is absent', async () => {
    delete process.env.CRON_SECRET

    const response = await GET(new NextRequest('http://localhost/api/internal/privacy-maintenance'))

    expect(response.status).toBe(503)
    expect(state.rpc).not.toHaveBeenCalled()
  })

  test('denies a caller without the exact bearer secret', async () => {
    const response = await GET(new NextRequest('http://localhost/api/internal/privacy-maintenance', {
      headers: { authorization: 'Bearer wrong' },
    }))

    expect(response.status).toBe(401)
    expect(state.rpc).not.toHaveBeenCalled()
  })

  test('drains retryable storage jobs and runs only approved retention policies', async () => {
    state.drain.mockResolvedValueOnce({ claimed: 2, completed: 1, pending: 1 })
    state.rpc.mockImplementation(async (name: string) => name === 'reconcile_legacy_client_erasures'
      ? { data: { clients_reconciled: 2 }, error: null }
      : { data: { policies_run: 1, rows_deleted: 3 }, error: null })
    const response = await GET(new NextRequest('http://localhost/api/internal/privacy-maintenance', {
      headers: { authorization: 'Bearer fixture-cron-secret' },
    }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      reconciliation: { clients_reconciled: 2 },
      storage: { claimed: 2, completed: 1, pending: 1 },
      retention: { policies_run: 1, rows_deleted: 3 },
    })
    expect(state.rpc).toHaveBeenCalledWith('reconcile_legacy_client_erasures', { p_limit: 100 })
    expect(state.rpc).toHaveBeenCalledWith('run_approved_privacy_retention', expect.objectContaining({ p_now: expect.any(String) }))
  })

  test('reports a failed outbox claim as unhealthy even when retention succeeds', async () => {
    state.drain.mockResolvedValueOnce({ claimed: 0, completed: 0, pending: 1, claimFailed: true })
    const response = await GET(new NextRequest('http://localhost/api/internal/privacy-maintenance', {
      headers: { authorization: 'Bearer fixture-cron-secret' },
    }))

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ error: 'Privacy maintenance did not complete.' })
  })

  test('reports legacy reconciliation failure before claiming storage work', async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: { message: 'database unavailable' } })
    const response = await GET(new NextRequest('http://localhost/api/internal/privacy-maintenance', {
      headers: { authorization: 'Bearer fixture-cron-secret' },
    }))

    expect(response.status).toBe(500)
    expect(state.drain).not.toHaveBeenCalled()
  })

  const authorizedRequest = () => new NextRequest('http://localhost/api/internal/privacy-maintenance', {
    headers: { authorization: 'Bearer fixture-cron-secret' },
  })

  test('keeps draining after retention until a batch comes back short', async () => {
    state.drain
      .mockResolvedValueOnce({ claimed: 100, completed: 99, pending: 1 })
      .mockResolvedValueOnce({ claimed: 7, completed: 7, pending: 0 })

    const response = await GET(authorizedRequest())

    await expect(response.json()).resolves.toMatchObject({
      storage: { claimed: 107, completed: 106, pending: 1 },
    })
    expect(state.drain).toHaveBeenCalledTimes(2)
    expect(state.drain).toHaveBeenCalledWith(expect.anything(), { limit: 100, deadline: expect.any(Number) })
    expect(state.rpc.mock.invocationCallOrder[1]).toBeLessThan(state.drain.mock.invocationCallOrder[0])
  })

  test('stops draining when the time budget is spent', async () => {
    let now = 1_000
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    state.drain.mockImplementation(async () => {
      now += 25_000
      return { claimed: 100, completed: 100, pending: 0 }
    })
    try {
      expect((await GET(authorizedRequest())).status).toBe(200)
      expect(state.drain).toHaveBeenCalledTimes(2)
    } finally {
      clock.mockRestore()
    }
  })

  test('still drains storage when retention fails, then reports the failure', async () => {
    state.rpc.mockImplementation(async (name: string) => name === 'reconcile_legacy_client_erasures'
      ? { data: { clients_reconciled: 0 }, error: null }
      : { data: null, error: { message: 'retention failed' } })

    const response = await GET(authorizedRequest())

    expect(response.status).toBe(500)
    expect(state.drain).toHaveBeenCalledOnce()
  })
})
