'use client'
import { useEffect, useRef } from 'react'

/**
 * The history entry that lets Android/browser Back close a Sheet or Dialog.
 * One listener and one stack are shared, so only the top overlay answers Back,
 * and an entry popped by code (Close, or a parent setting `open={false}`) is
 * never mistaken for the user pressing Back.
 */
type Entry = { id: string; onBack: () => void }

const stack: Entry[] = []
/** Entries whose overlay has closed or unmounted. */
const released = new Set<string>()
let pendingPops = 0
let serial = 0
let listening = false
let scrollMode: ScrollRestoration | null = null

const topEntryId = (): string | undefined => window.history.state?.overlayId

function onPopState() {
  // Put native scroll restoration back once the traversal has been applied.
  const mode = scrollMode
  if (mode) window.setTimeout(() => { window.history.scrollRestoration = mode })
  if (pendingPops > 0) {
    pendingPops -= 1
    return
  }
  stack[stack.length - 1]?.onBack()
}

function popEntry() {
  pendingPops += 1
  window.history.back()
}

function pushEntry(marker: 'uiSheet' | 'uiDialog', id: string) {
  const state = { [marker]: true, overlayId: id }
  const current = topEntryId()
  // One overlay closing as another opens: take over its entry, do not stack.
  if (current && released.has(current)) {
    window.history.replaceState(state, '')
    return
  }
  // The entry underneath keeps 'manual', so popping back to it does not undo a
  // scroll the closing action started.
  const mode = window.history.scrollRestoration
  if (mode) {
    scrollMode = mode
    window.history.scrollRestoration = 'manual'
  }
  window.history.pushState(state, '')
  if (mode) window.history.scrollRestoration = mode
}

/** Returns the close-from-inside handler (Close, Escape, scrim, drag). */
export function useOverlayHistory(open: boolean, ready: boolean, marker: 'uiSheet' | 'uiDialog', onBack: () => void) {
  const entryRef = useRef<string | null>(null)
  const onBackRef = useRef(onBack)
  useEffect(() => {
    onBackRef.current = onBack
  })

  useEffect(() => {
    if (!ready) return
    if (!open) {
      // Still holding an entry here means the parent closed us.
      const id = entryRef.current
      if (!id) return
      entryRef.current = null
      const path = window.location.pathname
      // Deferred, and skipped if a navigation or another overlay got there first.
      window.setTimeout(() => {
        if (window.location.pathname === path && topEntryId() === id) popEntry()
      })
      return
    }
    if (!listening) {
      window.addEventListener('popstate', onPopState)
      listening = true
    }
    // Strict Mode runs this twice; the second run reuses the first entry.
    let id = entryRef.current
    if (!id || topEntryId() !== id) {
      serial += 1
      id = `overlay-${Date.now()}-${serial}`
      pushEntry(marker, id)
      entryRef.current = id
    }
    released.delete(id)
    const entry: Entry = {
      id,
      onBack: () => {
        entryRef.current = null
        onBackRef.current()
      },
    }
    stack.push(entry)
    return () => {
      stack.splice(stack.indexOf(entry), 1)
      released.add(entry.id)
    }
  }, [open, ready, marker])

  return function dismissEntry() {
    const id = entryRef.current
    entryRef.current = null
    if (id && topEntryId() === id) popEntry()
  }
}
