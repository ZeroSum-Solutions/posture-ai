// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, waitFor, within } from '@testing-library/react'

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), resetPasswordForEmail: vi.fn() }))

vi.mock('@/lib/supabase/client', () => ({ createSupabaseBrowserClient: () => ({ auth }) }))
vi.mock('@/lib/auth/safe-next', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth/safe-next')>(),
  hardNavigate: vi.fn(),
}))

import ForgotPasswordPage from './forgot-password/page'
import SignInPage from './sign-in/page'

let root: Root | undefined
let container: HTMLElement

beforeEach(() => {
  auth.signInWithPassword.mockResolvedValue({ error: null })
  auth.resetPasswordForEmail.mockResolvedValue({ error: null })
  container = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  act(() => root?.unmount())
  container.remove()
  vi.clearAllMocks()
})

/** The server HTML is usable before React attaches: type an email, then hydrate. */
async function hydrateAfterTypingEmail(page: ReactElement) {
  container.innerHTML = renderToString(page)
  const form = within(container)
  ;(form.getByLabelText('Email') as HTMLInputElement).value = 'early@example.com'
  await act(async () => { root = hydrateRoot(container, page) })
  return form
}

describe('auth forms filled in before the page is interactive', () => {
  it('signs in with an email typed or autofilled before hydration', async () => {
    const form = await hydrateAfterTypingEmail(<SignInPage />)
    fireEvent.change(form.getByLabelText('Password'), { target: { value: 'TestPass1234!' } })
    expect((form.getByLabelText('Email') as HTMLInputElement).value).toBe('early@example.com')
    fireEvent.click(form.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(auth.signInWithPassword)
      .toHaveBeenCalledWith({ email: 'early@example.com', password: 'TestPass1234!' }))
  })

  it.each([['sign-in', <SignInPage key="s" />], ['forgot-password', <ForgotPasswordPage key="f" />]])(
    'keeps %s fields out of the URL when submitted before hydration',
    (_name, page) => {
      container.innerHTML = renderToString(page)
      expect([...new FormData(container.querySelector('form')!).keys()]).toEqual([])
    },
  )

  it('requests a reset for an email typed or autofilled before hydration', async () => {
    const form = await hydrateAfterTypingEmail(<ForgotPasswordPage />)
    fireEvent.click(form.getByRole('button', { name: 'Send reset link' }))
    await waitFor(() => expect(auth.resetPasswordForEmail)
      .toHaveBeenCalledWith('early@example.com', expect.anything()))
    expect(await form.findByText('early@example.com')).toBeTruthy()
  })
})
