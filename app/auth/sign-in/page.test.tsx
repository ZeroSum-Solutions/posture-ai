// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const signInWithPassword = vi.fn()
const hardNavigate = vi.hoisted(() => vi.fn())

vi.mock('@/lib/supabase/client', () => ({
  createSupabaseBrowserClient: () => ({ auth: { signInWithPassword } }),
}))
vi.mock('@/lib/auth/safe-next', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth/safe-next')>(),
  hardNavigate,
}))

import SignInPage from './page'

afterEach(() => {
  cleanup()
  signInWithPassword.mockReset()
  hardNavigate.mockReset()
  window.history.replaceState(null, '', '/')
})

async function signIn(url: string) {
  window.history.replaceState(null, '', url)
  signInWithPassword.mockResolvedValue({ error: null })
  render(<SignInPage />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'TestPass1234!' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  await waitFor(() => expect(hardNavigate).toHaveBeenCalled())
  return hardNavigate.mock.calls[0][0]
}

describe('SignInPage return destination', () => {
  it('carries the requested page through MFA', async () => {
    expect(await signIn('/auth/sign-in?next=%2Fclients%2Fabc%3Fview%3Dplan'))
      .toBe('/auth/mfa?next=%2Fclients%2Fabc%3Fview%3Dplan')
  })

  it.each(['/auth/sign-in', '/auth/sign-in?next=%2F%2Fevil.example'])(
    'falls back to the dashboard for %s',
    async (url) => {
      expect(await signIn(url)).toBe('/auth/mfa?next=%2Fdashboard')
    },
  )
})
