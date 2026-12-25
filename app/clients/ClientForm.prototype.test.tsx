// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import ClientForm from './ClientForm'

vi.mock('@/components/useLegalDocument', () => ({
  default: vi.fn(() => ({ document: null, error: 'unavailable', isLoading: false })),
}))
// ActionBar (components/ui) reads the route via usePathname.
vi.mock('next/navigation', () => ({ usePathname: () => '/clients/new' }))
afterEach(cleanup)

describe('ClientForm prototype operation', () => {
  test('creates a prototype record without rendering or submitting signature evidence', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(
      <ClientForm
        mode="create"
        operationMode="prototype"
        cancelHref="/clients"
        onSubmit={onSubmit}
      />,
    )

    expect(screen.queryByLabelText(/Type full name to sign/i)).toBeNull()
    fireEvent.change(screen.getByLabelText(/First Name/i), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/Last Name/i), { target: { value: 'Lovelace' } })
    fireEvent.submit(screen.getByRole('form', { name: 'New client form' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      first_name: 'Ada',
      last_name: 'Lovelace',
    })))
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('signer_name')
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('legal_document_id')
  })
})

describe('ClientForm date of birth (QA-024)', () => {
  test.each(['2099-01-01', '1899-12-31'])('refuses %s without submitting', async (dateOfBirth) => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<ClientForm mode="edit" initial={{ first_name: 'Ada', last_name: 'Lovelace' }} cancelHref="/clients" onSubmit={onSubmit} />)
    const input = screen.getByLabelText(/Date of Birth/i) as HTMLInputElement
    expect(input.max).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    fireEvent.change(input, { target: { value: dateOfBirth } })
    fireEvent.submit(screen.getByRole('form', { name: 'Edit client form' }))
    expect(await screen.findByText(/valid date of birth/i)).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('ClientForm stored measurements', () => {
  const renderEdit = () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<ClientForm mode="edit" initial={{ first_name: 'Ada', last_name: 'Lovelace', height_cm: 170, weight_kg: 70.15 }} cancelHref="/clients" onSubmit={onSubmit} />)
    return onSubmit
  }
  const save = () => fireEvent.submit(screen.getByRole('form', { name: 'Edit client form' }))

  test('keeps untouched height and weight exactly as stored', async () => {
    const onSubmit = renderEdit()
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: 'x' } })
    save()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ height_cm: 170, weight_kg: 70.15 })))
  })

  test('does not drift when units are switched back and forth', async () => {
    const onSubmit = renderEdit()
    fireEvent.click(screen.getByText('Metric (cm / kg)'))
    expect((screen.getByLabelText(/Height \(cm\)/) as HTMLInputElement).value).toBe('170')
    fireEvent.click(screen.getByText('US (in / lb)'))
    save()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ height_cm: 170, weight_kg: 70.15 })))
  })

  test('stores a measurement the practitioner typed', async () => {
    const onSubmit = renderEdit()
    fireEvent.change(screen.getByLabelText(/Height \(in\)/), { target: { value: '70' } })
    save()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ height_cm: 177.8, weight_kg: 70.15 })))
  })
})
