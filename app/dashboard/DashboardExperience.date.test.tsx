// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, test, vi } from 'vitest'
import DashboardExperience from './DashboardExperience'
import { buildTodayModel } from './todayModel'

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ refresh: vi.fn() }) }))
afterEach(() => { cleanup(); vi.useRealTimers() })

const model = buildTodayModel({
  awaiting: [], awaitingTotal: 0, recent: [], rescan: null,
  counts: { activeClients: 1, clientsAddedThisWeek: 0, scansThisWeek: 0, scansPriorWeek: 0, averageScoreThisWeek: null, averageScorePriorWeek: null },
  now: Date.parse('2026-12-25T01:00:00.000Z'),
})
const screenElement = <DashboardExperience model={model} practitionerInitials="AL" loadError={null} />

test("dates Today from the browser's clock, never the server's", () => {
  vi.useFakeTimers()
  // Local 17:00 on Thu 24 Dec, whatever zone the test runs in.
  vi.setSystemTime(new Date(2026, 11, 24, 17, 0))

  expect(renderToString(screenElement)).not.toContain('24 Dec')
  render(screenElement)
  expect(screen.getByText('Thu 24 Dec', { exact: false }).textContent).toMatch(/^Thu,? 24 Dec$/)
})
