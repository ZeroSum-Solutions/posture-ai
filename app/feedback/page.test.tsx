// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import FeedbackPage from './page'

vi.mock('next/navigation', () => ({ usePathname: () => '/feedback' }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('FeedbackPage', () => {
  it('uses an app-path pattern accepted by modern browser Unicode-set regexes', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ feedback: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })))
    render(<FeedbackPage />)

    const pattern = screen.getByLabelText('App path').getAttribute('pattern')
    expect(pattern).toBeTruthy()
    expect(() => new RegExp(pattern!, 'v')).not.toThrow()
  })
})
