import { afterEach, describe, expect, it, vi } from 'vitest'
import { register } from '../instrumentation'

const VERIFIED = 'tables verified in Supabase'

// Drives the real Supabase client: a HEAD 404 has no body, which postgrest-js
// reports as success, so a mocked error object cannot catch a blind probe.
function stubDatabase(missingTable?: string) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const table = new URL(String(input)).pathname.split('/').pop()
    if (table !== missingTable) return new Response('[]', { status: 200 })
    if (init?.method === 'HEAD') return new Response(null, { status: 404 })
    return new Response(JSON.stringify({ code: 'PGRST205', message: `Could not find the table ${table}` }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })
  }))
}

async function runRegister() {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  await register()
  return { logs: log.mock.calls.flat().join('\n'), errors: error.mock.calls.flat().join('\n') }
}

describe('startup schema check', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function stubEnvironment() {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.invalid')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
  }

  it('reports a missing table instead of the success line', async () => {
    stubEnvironment()
    stubDatabase('api_rate_limits')

    const { logs, errors } = await runRegister()

    expect(logs).not.toContain(VERIFIED)
    expect(errors).toContain('Table api_rate_limits error: PGRST205')
  })

  it('logs the success line when every table answers', async () => {
    stubEnvironment()
    stubDatabase()

    const { logs, errors } = await runRegister()

    expect(logs).toContain(VERIFIED)
    expect(errors).toBe('')
  })
})
