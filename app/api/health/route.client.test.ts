import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

// Drives the real Supabase client: a HEAD 404 has no body, which postgrest-js
// reports as success, so a mocked error object cannot catch a blind probe.
function stubDatabase(missingRpc?: string) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const name = new URL(String(input)).pathname.split('/').pop()
    if (name !== missingRpc) return new Response('[]', { status: 200 })
    if (init?.method === 'HEAD') return new Response(null, { status: 404 })
    return new Response(JSON.stringify({ code: 'PGRST202', message: `Could not find the function ${name}` }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })
  }))
}

describe('GET /api/health RPC probes against the real client', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function stubEnvironment() {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.invalid')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  }

  it.each([
    'list_owned_clients_page',
    'owned_client_directory_summary',
    'owned_client_longest_since_scan',
  ])('reports pending_migration when %s is missing', async (rpc) => {
    stubEnvironment()
    stubDatabase(rpc)

    const response = await GET()

    expect(response.status).toBe(503)
    expect((await response.json()).schema).toBe('pending_migration')
  })

  it('reports ready when every probe answers', async () => {
    stubEnvironment()
    stubDatabase()

    const response = await GET()

    expect(response.status).toBe(200)
    expect((await response.json()).schema).toBe('ready')
  })
})
