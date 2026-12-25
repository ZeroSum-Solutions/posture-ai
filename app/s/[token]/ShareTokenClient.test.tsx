// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SessionSnapshot } from '@/lib/workout/generateWorkoutSession'
import ShareTokenClient from './ShareTokenClient'

vi.mock('framer-motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('framer-motion')>(),
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  motion: {
    div: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => true,
}))

const slugs = ['one', 'two', 'three', 'four']
const snapshot: SessionSnapshot = {
  version: 1,
  week: 1,
  capability: 'standard',
  priorities: [],
  items: slugs.map((slug, index) => ({
    index,
    slug,
    baseSlug: slug,
    name: `Exercise ${slug}`,
    category: 'mobility',
    stepLabel: 'Loosen',
    priorityKey: 'shoulders',
    priorityLabel: 'Shoulder mobility',
    isIntegrative: false,
    instructions: 'Move slowly.',
    timing: { kind: 'reps', sets: 1, repsPerSet: 5, restSeconds: 0 },
  })),
  estimatedDurationSec: 120,
  disclaimer: 'Screening notice.',
}
const key = 'postureai:resume:share-token'

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
    JSON.stringify({ snapshot, estimatedDurationSec: 120, clientFirstName: null, expiresAt: null }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )))
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('shared workout resume point', () => {
  test('keeps the stored position and results when the pain check is answered', async () => {
    const items = slugs.map((slug, index) => ({ slug, completed: index < 3, skipped: false }))
    localStorage.setItem(key, JSON.stringify({ index: 3, items, revision: 4 }))
    render(<ShareTokenClient token="share-token" />)

    fireEvent.click(await screen.findByTestId('share-start-workout'))
    fireEvent.click(await screen.findByTestId('red-flag-no'))

    expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ index: 3, items })
  })
})
