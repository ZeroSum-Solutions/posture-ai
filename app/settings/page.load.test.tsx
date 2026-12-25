// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

// A failed settings load leaves the forms showing defaults. Saving them would
// overwrite the stored values, so both saves stay blocked until a load succeeds.
const single = vi.fn()

vi.mock('@/lib/supabase/client', () => ({
  createSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'practitioner-1' } } }), signOut: vi.fn() },
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
  }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

import SettingsPage from './page'
import { ToastProvider } from '@/components/ui/Toast'

describe('SettingsPage failed loads', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('does not save organization settings that never loaded', async () => {
    single.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void url
      void init
      return { ok: false, status: 500, json: async () => ({ error: 'boom' }) }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsPage />, { wrapper: ToastProvider })

    fireEvent.click(await screen.findByRole('button', { name: /Privacy & data/ }))
    const save = await screen.findByRole('button', { name: 'Save organization' })
    fireEvent.click(save)
    fireEvent.submit(save.closest('form')!)

    await waitFor(() => expect(save.getAttribute('aria-disabled')).toBe('true'))
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([])
    // The load error stays until dismissed (sticky), not for 4 seconds.
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy()
  })

  it('does not save practice info that never loaded', async () => {
    single.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void url
      void init
      return { ok: true, status: 200, json: async () => ({ organization: null }) }
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<SettingsPage />, { wrapper: ToastProvider })

    fireEvent.click(await screen.findByRole('button', { name: /Practice info/ }))
    const save = await screen.findByRole('button', { name: /^Save changes/ })
    fireEvent.click(save)
    fireEvent.submit(document.getElementById(save.getAttribute('form')!)!)

    expect(save.getAttribute('aria-disabled')).toBe('true')
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([])
  })
})
