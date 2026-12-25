'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { useKeyboardInset } from '@/components/ui/useKeyboardInset'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import { askAssistant, historyFor, type AssistantFailure, type Exchange } from './askAssistant'
import AssistantPanel from './AssistantPanel'
import { useActionBarClearance } from './useActionBarClearance'
import styles from './Assistant.module.css'

/**
 * The floating entry point and the only holder of the conversation. It lives in
 * memory: AppShell keys this by user, and a sign-out or account change clears it.
 */
export default function AssistantLauncher({
  userId,
  pathname,
  hidden,
}: {
  userId: string
  pathname: string
  /** Screens without app chrome. The conversation is kept for the way back. */
  hidden: boolean
}) {
  const [open, setOpen] = useState(false)
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<AssistantFailure | null>(null)
  const request = useRef<AbortController | null>(null)
  const nextId = useRef(1)
  const keyboardOpen = useKeyboardInset() > 0
  const clearance = useActionBarClearance(!hidden, pathname)

  const cancel = useCallback(() => {
    request.current?.abort()
    request.current = null
    setSending(false)
  }, [])

  const changeOpen = useCallback((next: boolean) => {
    setOpen(next)
    if (next) return
    cancel()
    setFailure(current => (current === 'disabled' ? current : null))
  }, [cancel])

  useEffect(() => () => request.current?.abort(), [])

  // A navigation the panel did not start (history, redirect) onto a bare screen.
  if (hidden && (open || sending)) {
    setOpen(false)
    setSending(false)
  }
  useEffect(() => {
    if (!hidden) return
    request.current?.abort()
    request.current = null
  }, [hidden])

  // AuthSessionGuard keeps public pages mounted after a sign-out, so listen here too.
  useEffect(() => {
    const supabase = createSupabaseBrowserClient()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const changed = session?.user.id !== undefined && session.user.id !== userId
      if (event !== 'SIGNED_OUT' && !changed) return
      cancel()
      setExchanges([])
      setDraft('')
      setFailure(null)
      setOpen(false)
    })
    return () => subscription.unsubscribe()
  }, [userId, cancel])

  async function send(text: string) {
    const message = text.trim()
    // The ref, not state: two submits can arrive before a re-render.
    if (!message || request.current) return
    const controller = new AbortController()
    request.current = controller
    setSending(true)
    setFailure(null)
    const result = await askAssistant({ message, history: historyFor(exchanges), pathname }, controller.signal)
    if (controller.signal.aborted) return
    request.current = null
    setSending(false)
    if (!result.ok) {
      setFailure(result.failure)
      return
    }
    const id = nextId.current++
    setExchanges(current => [...current, { id, pathname, question: message, answer: result.answer }])
    setDraft('')
  }

  return (
    <>
      {!hidden && (
        <div
          className={styles.launcher}
          style={clearance === null ? undefined : { bottom: clearance }}
          data-keyboard-open={keyboardOpen ? 'true' : undefined}
        >
          <Button
            variant="secondary"
            size="sm"
            icon="info-circle-linear"
            aria-label="Ask the assistant"
            aria-haspopup="dialog"
            onClick={event => {
              // Safari does not focus a clicked button; the Sheet returns focus here.
              event.currentTarget.focus()
              changeOpen(true)
            }}
          >
            Ask
          </Button>
        </div>
      )}
      <AssistantPanel
        open={open && !hidden}
        onOpenChange={changeOpen}
        pathname={pathname}
        exchanges={exchanges}
        draft={draft}
        onDraftChange={setDraft}
        sending={sending}
        failure={failure}
        onSend={send}
      />
    </>
  )
}
