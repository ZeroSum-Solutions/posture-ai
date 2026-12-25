// @vitest-environment jsdom
import { StrictMode, useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dialog } from './Dialog'
import { Sheet } from './Sheet'

/**
 * history traversal and the deferred clean-up pop are chained timers. Several
 * short hops keep the order under load, where one longer timer can win the race.
 */
const settle = () => act(async () => {
  for (let hop = 0; hop < 10; hop += 1) await new Promise(resolve => setTimeout(resolve, 5))
})
const press = (name: string) => fireEvent.click(screen.getByText(name))
const back = async () => { window.history.back(); await settle() }

function Harness() {
  const [sheet, setSheet] = useState(false)
  const [dialog, setDialog] = useState(false)
  return (
    <>
      <button onClick={() => setSheet(true)}>open sheet</button>
      <Sheet open={sheet} onOpenChange={setSheet} title="Menu">
        <button onClick={() => setSheet(false)}>archive</button>
        <button onClick={() => { setSheet(false); window.history.pushState({ page: 'next' }, '', '/next') }}>navigate</button>
        <button onClick={() => { setSheet(false); setDialog(true) }}>swap</button>
        <button onClick={() => setDialog(true)}>confirm over sheet</button>
      </Sheet>
      <Dialog open={dialog} onOpenChange={setDialog} title="Sure?" confirm={{ label: 'Yes', onConfirm: () => setDialog(false) }} />
    </>
  )
}

const state = () => window.history.state as Record<string, unknown> | null

describe('overlay history entries', () => {
  beforeEach(async () => {
    window.history.pushState({ page: 'base' }, '', '/base')
    render(<StrictMode><Harness /></StrictMode>)
  })
  afterEach(async () => {
    cleanup()
    await settle()
    vi.restoreAllMocks()
  })

  it('a parent-driven close consumes the entry the sheet pushed', async () => {
    press('open sheet')
    press('archive')
    await settle()
    expect(state()).toEqual({ page: 'base' })
  })

  it('a parent-driven dialog close consumes its entry', async () => {
    press('open sheet')
    press('swap')
    await settle()
    press('Yes')
    await settle()
    expect(state()).toEqual({ page: 'base' })
  })

  it('does not pop a navigation made in the same action', async () => {
    press('open sheet')
    press('navigate')
    await settle()
    expect(window.location.pathname).toBe('/next')
    expect(state()).toEqual({ page: 'next' })
  })

  it('closing one overlay and opening another leaves one entry, and Back closes the new one', async () => {
    press('open sheet')
    press('swap')
    await settle()
    expect(screen.getByRole('dialog', { name: 'Sure?' })).toBeTruthy()

    await back()
    expect(state()).toEqual({ page: 'base' })
    expect(screen.queryByText('Yes')?.closest('[inert]') ?? null).toBeNull()
  })

  it('closing a dialog stacked on a sheet leaves the sheet open', async () => {
    const pops = vi.fn()
    press('open sheet')
    press('confirm over sheet')
    await settle()
    window.addEventListener('popstate', pops)
    press('Yes')
    await settle()
    window.removeEventListener('popstate', pops)

    expect(pops).toHaveBeenCalledTimes(1)
    expect(state()?.uiSheet).toBe(true)
    await back()
    expect(state()).toEqual({ page: 'base' })
  })
})
