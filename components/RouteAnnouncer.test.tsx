// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let pathname = '/dashboard'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

import RouteAnnouncer from './RouteAnnouncer'

function Page() {
  return (
    <main id="main">
      <h1>Title</h1>
      <RouteAnnouncer />
    </main>
  )
}

async function flushFrame() {
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  })
}

describe('RouteAnnouncer', () => {
  beforeEach(() => {
    pathname = '/dashboard'
  })
  afterEach(cleanup)

  it('leaves the heading alone on first paint, even under Strict Mode', async () => {
    const { getByRole } = render(<StrictMode><Page /></StrictMode>)
    await flushFrame()
    const heading = getByRole('heading', { name: 'Title' })
    expect(heading.hasAttribute('tabindex')).toBe(false)
    expect(document.activeElement).not.toBe(heading)
  })

  it('moves focus to the new page heading after a client-side navigation', async () => {
    const { getByRole, rerender } = render(<StrictMode><Page /></StrictMode>)
    pathname = '/clients'
    rerender(<StrictMode><Page /></StrictMode>)
    await flushFrame()
    const heading = getByRole('heading', { name: 'Title' })
    expect(heading.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(heading)
  })

  function Late({ ready }: { ready: boolean }) {
    return (
      <>
        <button type="button">Elsewhere</button>
        <main id="main">{ready ? <h1>Late title</h1> : <p>Loading</p>}</main>
        <RouteAnnouncer />
      </>
    )
  }

  it('moves focus to a heading that mounts after the route skeleton', async () => {
    const { getByRole, rerender } = render(<Late ready={false} />)
    pathname = '/clients'
    rerender(<Late ready={false} />)
    await flushFrame()
    expect(document.activeElement).toBe(getByRole('main'))

    await act(async () => { rerender(<Late ready />) })
    expect(document.activeElement).toBe(getByRole('heading', { name: 'Late title' }))
  })

  it('leaves focus alone if the user moved on before the heading mounted', async () => {
    const { getByRole, rerender } = render(<Late ready={false} />)
    pathname = '/clients'
    rerender(<Late ready={false} />)
    await flushFrame()
    getByRole('button', { name: 'Elsewhere' }).focus()

    await act(async () => { rerender(<Late ready />) })
    expect(document.activeElement).toBe(getByRole('button', { name: 'Elsewhere' }))
  })
})
