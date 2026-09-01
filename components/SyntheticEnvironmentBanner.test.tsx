// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SyntheticEnvironmentBanner from './SyntheticEnvironmentBanner'

describe('SyntheticEnvironmentBanner', () => {
  it('makes the environment and two-step solo-owner login explicit', () => {
    render(<SyntheticEnvironmentBanner tier="staging" />)
    const text = screen.getByRole('status').textContent
    expect(text).toContain('Synthetic staging')
    expect(text).toContain('invited owner email')
    expect(text).toContain('authenticator code')
    expect(text).toContain('No real client data')
  })

  it('does not render for production', () => {
    const { container } = render(<SyntheticEnvironmentBanner tier="production" />)
    expect(container.innerHTML).toBe('')
  })
})
