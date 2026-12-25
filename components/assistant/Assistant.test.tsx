// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppShell from '@/components/AppShell'
import { historyFor, isAppPath, type Exchange } from './askAssistant'
import { isAssistantEnabledFor } from './assistantAccess'

const nav = vi.hoisted(() => ({ pathname: '/dashboard', push: vi.fn(), replace: vi.fn() }))
const auth = vi.hoisted(() => ({ listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>() }))

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}))
vi.mock('@/lib/supabase/client', () => ({ createSupabaseBrowserClient: () => ({ auth: {
  onAuthStateChange: (callback: (event: string, session: { user: { id: string } } | null) => void) => {
    auth.listeners.add(callback)
    return { data: { subscription: { unsubscribe: () => auth.listeners.delete(callback) } } }
  },
} }) }))
vi.mock('@/lib/training/offline', () => ({
  synchronizeTrainingOfflineAuth: async () => {},
  trainingOfflineAuthState: () => ({ kind: 'unknown' }),
}))
// The rest of the shell's chrome is covered by its own tests.
vi.mock('@/components/array/AmbientField', () => ({ default: () => null }))
vi.mock('@/components/ChunkErrorRecovery', () => ({ default: () => null }))
vi.mock('@/components/MotionOrchestrator', () => ({ default: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@/components/RouteAnnouncer', () => ({ default: () => null }))
vi.mock('@/components/ui/RouteProgress', () => ({ default: () => null }))
vi.mock('@/components/ui/TabBar', () => ({ default: () => null }))

const fetchMock = vi.fn<typeof fetch>()

const answer = {
  reply: 'First paragraph.\n\n<b>not markup</b>',
  sources: [{ label: 'Client list', href: '/clients' }],
  proposals: [
    { id: 'p1', label: 'Open capture', description: 'Start a new screening.', href: '/assessments/new' },
    { id: 'p2', label: 'Elsewhere', description: 'Leaves the app.', href: '//example.com/x' },
  ],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function shell(props: { assistantEnabled?: boolean; userId?: string } = {}) {
  return (
    <AppShell
      assistantEnabled={props.assistantEnabled ?? true}
      clinicalContentEnabled
      navigationAudience="practitioner"
      renderedUserId={props.userId ?? 'user-a'}
    >
      <p>Page</p>
    </AppShell>
  )
}

const launcher = () => screen.queryByRole('button', { name: 'Ask the assistant' })
const composer = () => screen.getByRole('textbox', { name: 'Your question' }) as HTMLTextAreaElement
const openPanel = () => fireEvent.click(launcher()!)
const ask = (text: string) => {
  fireEvent.change(composer(), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
}

beforeEach(() => {
  nav.pathname = '/dashboard'
  nav.push.mockReset()
  nav.replace.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(async () => {
  cleanup()
  auth.listeners.clear()
  vi.unstubAllGlobals()
  // A closed Sheet pops its history entry later; let it land before the next test.
  for (let hop = 0; hop < 10; hop += 1) await new Promise(resolve => setTimeout(resolve, 5))
})

describe('assistant access', () => {
  const env = {
    POSTURE_ASSISTANT_ENABLED: '1',
    POSTURE_ASSISTANT_PROVIDER: 'openrouter',
    POSTURE_ASSISTANT_API_KEY: 'test-key',
    POSTURE_ASSISTANT_MODEL: 'test-model',
  }
  const practitioner = { ok: true, userId: 'u', actorKind: 'practitioner', subjectId: null } as const

  it('is on only for a signed-in practitioner with configuration', () => {
    expect(isAssistantEnabledFor(practitioner, env)).toBe(true)
    expect(isAssistantEnabledFor(practitioner, {})).toBe(false)
    expect(isAssistantEnabledFor({ ...practitioner, actorKind: 'athlete' }, env)).toBe(false)
    expect(isAssistantEnabledFor({ ok: false, status: 401, code: 'unauthorized' }, env)).toBe(false)
  })

  it('has no launcher when disabled or on screens without the tab bar', () => {
    const view = render(shell({ assistantEnabled: false }))
    expect(launcher()).toBeNull()
    for (const pathname of ['/assessments/new', '/privacy', '/', '/s/token', '/auth/sign-in']) {
      nav.pathname = pathname
      view.rerender(shell())
      expect(launcher(), pathname).toBeNull()
    }
  })
})

describe('assistant panel', () => {
  it('names the screen, focuses the composer and changes suggestions with the page', async () => {
    const view = render(shell())
    openPanel()
    expect(await screen.findByRole('dialog', { name: 'Assistant' })).toBeTruthy()
    expect(document.activeElement).toBe(composer())
    expect(screen.getByText('Current screen: Today')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'What needs my attention today?' })).toBeTruthy()

    nav.pathname = '/assessments/abc'
    view.rerender(shell())
    expect(screen.getByText('Current screen: Assessment results')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Explain these findings in plain words.' })).toBeTruthy()
  })

  it('returns focus to the launcher on Escape', async () => {
    render(shell())
    openPanel()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(launcher()))
  })

  it('sends the contract shape and renders plain text, app links and proposals', async () => {
    fetchMock.mockImplementation(async () => json(answer))
    render(shell())
    openPanel()
    ask('  What now?  ')

    expect(await screen.findByText('First paragraph.')).toBeTruthy()
    expect(screen.getByText('<b>not markup</b>')).toBeTruthy()
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({
      message: 'What now?', history: [], page: { pathname: '/dashboard' },
    })
    expect(composer().value).toBe('')
    expect(screen.getByRole('link', { name: 'Client list' }).getAttribute('href')).toBe('/clients')
    const proposal = screen.getByRole('link', { name: 'Open capture' })
    expect(proposal.getAttribute('href')).toBe('/assessments/new')
    expect(screen.queryByRole('link', { name: 'Elsewhere' })).toBeNull()

    ask('And then?')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]!.body)).history).toEqual([
      { role: 'user', content: 'What now?' },
      { role: 'assistant', content: answer.reply },
    ])

    fireEvent.click(screen.getAllByRole('link', { name: 'Open capture' })[0]!)
    expect(nav.replace).toHaveBeenCalledWith('/assessments/new')
  })

  it('keeps the typed text on failure and sends it again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json(answer))
    render(shell())
    openPanel()
    ask('Keep me')

    expect(await screen.findByText('The assistant could not answer. Your text is still here.')).toBeTruthy()
    expect(composer().value).toBe('Keep me')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('First paragraph.')).toBeTruthy()
  })

  it.each([
    [429, {}, 'Too many questions just now. Wait a minute, then retry.'],
    [404, {}, 'The assistant is turned off.'],
    [200, { reply: 'x', sources: [], proposals: [], extra: true }, 'The reply could not be read. Your text is still here.'],
  ])('explains a %s response', async (status, body, message) => {
    fetchMock.mockResolvedValue(json(body, status))
    render(shell())
    openPanel()
    ask('Hello')
    expect(await screen.findByText(message)).toBeTruthy()
    expect(composer().value).toBe('Hello')
    expect(composer().disabled).toBe(status === 404)
  })

  it('sends one request at a time and aborts it on close', async () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => {}))
    render(shell())
    openPanel()
    fireEvent.change(composer(), { target: { value: 'Once' } })
    const form = composer().closest('form')!
    act(() => { fireEvent.submit(form); fireEvent.submit(form) })
    fireEvent.keyDown(composer(), { key: 'Enter', metaKey: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const signal = fetchMock.mock.calls[0]![1]!.signal!
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(signal.aborted).toBe(true)
  })

  it('clears the conversation when the user changes or signs out', async () => {
    fetchMock.mockImplementation(async () => json(answer))
    const view = render(shell())
    openPanel()
    ask('Private question')
    await screen.findByText('First paragraph.')

    view.rerender(shell({ userId: 'user-b' }))
    await waitFor(() => expect(screen.queryByText('Private question')).toBeNull())
    openPanel()
    expect(screen.queryByText('Private question')).toBeNull()

    ask('Another question')
    await screen.findByText('First paragraph.')
    nav.pathname = '/privacy'
    view.rerender(shell({ userId: 'user-b' }))
    act(() => { auth.listeners.forEach(listener => listener('SIGNED_OUT', null)) })
    nav.pathname = '/dashboard'
    view.rerender(shell({ userId: 'user-b' }))
    openPanel()
    expect(screen.queryByText('Another question')).toBeNull()
  })
})

describe('assistant helpers', () => {
  it('trims history to the contract limits', () => {
    const exchanges: Exchange[] = Array.from({ length: 10 }, (_, id) => ({
      id, pathname: '/dashboard', question: `q${id}`, answer: { reply: 'r'.repeat(5_000), sources: [], proposals: [] },
    }))
    const history = historyFor(exchanges)
    expect(history).toHaveLength(12)
    expect(history[0]).toEqual({ role: 'user', content: 'q4' })
    expect(history[1]!.content).toHaveLength(4_000)
  })

  it('follows only links that stay in the app', () => {
    expect(isAppPath('/clients/1?tab=a')).toBe(true)
    for (const href of ['//example.com', '/\\example.com', '/\t/example.com', 'https://example.com']) {
      expect(isAppPath(href), JSON.stringify(href)).toBe(false)
    }
  })
})
