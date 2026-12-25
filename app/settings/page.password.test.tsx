// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

// Re-checking the current password with signInWithPassword on the cookie-backed
// client replaces an MFA user's AAL2 session with an AAL1 one, and GoTrue then
// refuses updateUser. The check has to run on a throwaway client.
const session = { signInWithPassword: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() }
const temp = { signInWithPassword: vi.fn(), signOut: vi.fn() }
const createClient = vi.hoisted(() => vi.fn())

vi.mock('@supabase/supabase-js', () => ({ createClient }))

vi.mock('@/lib/supabase/client', () => ({
  createSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'practitioner-1', email: 'a@b.test' } } }), ...session },
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: { display_name: 'Dr. Test', practice_name: null, logo_storage_path: null } }) }),
      }),
    }),
  }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

import SettingsPage from './page'
import { ToastProvider } from '@/components/ui/Toast'

async function submitPasswordChange() {
  render(<SettingsPage />, { wrapper: ToastProvider })
  fireEvent.click(await screen.findByRole('button', { name: /Privacy & data/ }))
  fireEvent.change(await screen.findByLabelText('Current password'), { target: { value: 'old-password-123' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password-456789' } })
  fireEvent.submit(document.getElementById('password-change-form')!)
}

describe('SettingsPage password change', () => {
  beforeEach(() => {
    createClient.mockReset().mockReturnValue({ auth: temp })
    for (const fn of [...Object.values(session), ...Object.values(temp)]) fn.mockReset().mockResolvedValue({ error: null })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ organization: null }) })))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('verifies on a throwaway client and updates on the signed-in one', async () => {
    await submitPasswordChange()

    expect((await screen.findByText('Password updated successfully'))).toBeTruthy()
    expect(createClient.mock.calls[0]?.[2]).toEqual({ auth: { persistSession: false, autoRefreshToken: false } })
    expect(temp.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.test', password: 'old-password-123' })
    expect(temp.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(session.signInWithPassword).not.toHaveBeenCalled()
    expect(session.signOut).not.toHaveBeenCalled()
    expect(session.updateUser).toHaveBeenCalledWith({ password: 'new-password-456789' })
  })

  it('rejects a wrong current password without updating', async () => {
    temp.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    session.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    await submitPasswordChange()

    expect(await screen.findByText('Current password is incorrect.')).toBeTruthy()
    expect(session.updateUser).not.toHaveBeenCalled()
  })

  it('shows the toast above the open sheet, outside the inert page', async () => {
    await submitPasswordChange()

    const message = await screen.findByText('Password updated successfully')
    expect(message.closest('[data-overlay-live]')?.parentElement).toBe(document.body)
    expect(message.closest('[inert]')).toBeNull()
  })

  it('does not show provider error text when the update fails', async () => {
    session.updateUser.mockResolvedValue({ error: { message: 'AAL2 session is required' } })
    await submitPasswordChange()

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not update your password/i))
    expect(screen.queryByText(/AAL2/)).toBeNull()
  })
})
