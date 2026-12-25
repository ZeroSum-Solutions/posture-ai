// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchField } from './SearchField'

afterEach(cleanup)

describe('SearchField', () => {
  it('has no clear button until text is entered, then clears on click', () => {
    vi.useFakeTimers()
    const onQueryChange = vi.fn()
    render(<SearchField label="Search clients" onQueryChange={onQueryChange} />)

    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()

    const input = screen.getByRole('textbox', { name: 'Search clients' })
    fireEvent.change(input, { target: { value: 'Ada' } })

    const clearButton = screen.getByRole('button', { name: 'Clear search' })
    fireEvent.click(clearButton)

    expect((input as HTMLInputElement).value).toBe('')
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
    vi.useRealTimers()
  })

  it('emits the same query again when it is retyped after Clear', () => {
    vi.useFakeTimers()
    const onQueryChange = vi.fn()
    render(<SearchField label="Search muscles" onQueryChange={onQueryChange} />)
    const input = screen.getByRole('textbox', { name: 'Search muscles' }) as HTMLInputElement
    input.disabled = false

    fireEvent.change(input, { target: { value: 'glute' } })
    act(() => { vi.advanceTimersByTime(250) })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    fireEvent.change(input, { target: { value: 'glute' } })
    act(() => { vi.advanceTimersByTime(250) })

    expect(onQueryChange.mock.calls).toEqual([['glute'], [''], ['glute']])
    vi.useRealTimers()
  })

  it('drops the pending query when cleared before the debounce settles', () => {
    vi.useFakeTimers()
    const onQueryChange = vi.fn()
    render(<SearchField label="Search muscles" onQueryChange={onQueryChange} />)
    const input = screen.getByRole('textbox', { name: 'Search muscles' })

    fireEvent.change(input, { target: { value: 'ab' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    act(() => { vi.advanceTimersByTime(1000) })

    expect(onQueryChange.mock.calls).toEqual([['']])
    vi.useRealTimers()
  })
})
