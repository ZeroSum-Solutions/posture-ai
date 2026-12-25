'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

/** How long to wait for a heading behind a route's loading skeleton. */
const HEADING_WAIT_MS = 10_000

function focusTarget(target: HTMLElement) {
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
}

/**
 * Route-change accessibility: Next.js announces the new page; this moves focus
 * to the page's `<h1>` (or `#main` while the page
 * has none, moving on when a route skeleton gives way to one) so a screen-reader or keyboard user lands somewhere meaningful
 * instead of staying on a now-stale control. Never fires on the first paint —
 * only a client-side navigation counts as a "route change".
 */
export default function RouteAnnouncer() {
  const pathname = usePathname() ?? ''
  // The last path focus was handled for. Comparing paths (not a first-render
  // flag) keeps Strict Mode's double effect run from counting as a navigation
  // and tagging the h1 before streamed regions hydrate.
  const lastPath = useRef(pathname)

  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    // Let the new route's DOM commit (and the entrance transition start)
    // before reading its heading and moving focus.
    let observer: MutationObserver | undefined
    let timeout: number | undefined
    const stopWaiting = () => {
      observer?.disconnect()
      window.clearTimeout(timeout)
    }
    const frame = requestAnimationFrame(() => {
      const main = document.getElementById('main')
      if (!main) return
      const heading = main.querySelector('h1')
      focusTarget(heading ?? main)
      if (heading) return
      observer = new MutationObserver(() => {
        const late = main.querySelector('h1')
        if (!late) return
        stopWaiting()
        // Only if the user has not moved on in the meantime.
        const active = document.activeElement
        if (active === main || active === document.body) focusTarget(late)
      })
      observer.observe(main, { childList: true, subtree: true })
      timeout = window.setTimeout(stopWaiting, HEADING_WAIT_MS)
    })
    return () => {
      cancelAnimationFrame(frame)
      stopWaiting()
    }
  }, [pathname])

  // Next.js's own route announcer speaks the new page title; this component
  // only moves focus (a second live region would double the announcement and
  // collide with pages' own role="status" regions).
  return null
}
