// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import EditClientPage from './EditClientPageClient'

const { push, router } = vi.hoisted(() => {
  const push = vi.fn()
  return { push, router: { push, refresh: vi.fn() } }
})
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useParams: () => ({ id: 'client-1' }),
  usePathname: () => '/clients/client-1/edit',
}))
vi.mock('@/lib/supabase/client', () => ({
  createSupabaseBrowserClient: () => {
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      single: async () => ({ data: { first_name: 'Ada', last_name: 'Lovelace' }, error: null }),
    }
    return { auth: { getUser: async () => ({ data: { user: { id: 'p1' } } }) }, from: () => query }
  },
}))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); push.mockReset() })

it.each([
  ['the network is down', () => Promise.reject(new TypeError('Failed to fetch')), 'Failed to save changes. Check your connection and try again.'],
  ['the response is not JSON', () => Promise.resolve(new Response('<html>', { status: 502 })), 'Failed to save changes. Check your connection and try again.'],
  ['the server explains the refusal', () => Promise.resolve(Response.json({ error: 'Server copy' }, { status: 409 })), 'Server copy'],
])('shows readable copy when %s (QA-031)', async (_label, respond, copy) => {
  vi.stubGlobal('fetch', vi.fn(respond))
  render(<EditClientPage />)
  fireEvent.submit(await screen.findByRole('form', { name: 'Edit client form' }))
  expect((await screen.findByRole('alert')).textContent).toBe(copy)
  expect(push).not.toHaveBeenCalled()
})
