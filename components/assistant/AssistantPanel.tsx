'use client'

import { useEffect, useRef, useTransition, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Sheet } from '@/components/ui/Sheet'
import { Textarea } from '@/components/ui/Textarea'
import { ASSISTANT_MAX_MESSAGE_LENGTH } from '@/lib/assistant/contracts'
import { FAILURE_COPY, isAppPath, type AssistantFailure, type Exchange } from './askAssistant'
import { screenContext } from './screenContext'
import styles from './Assistant.module.css'

export interface AssistantPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  pathname: string
  exchanges: readonly Exchange[]
  draft: string
  onDraftChange: (draft: string) => void
  sending: boolean
  failure: AssistantFailure | null
  onSend: (text: string) => void
}

function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n/).filter(part => part.trim().length > 0)
}

export default function AssistantPanel({
  open,
  onOpenChange,
  pathname,
  exchanges,
  draft,
  onDraftChange,
  sending,
  failure,
  onSend,
}: AssistantPanelProps) {
  const router = useRouter()
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const latestRef = useRef<HTMLDivElement>(null)
  const followed = useRef(false)
  const [leaving, startLeaving] = useTransition()
  const screen = screenContext(pathname)
  const disabled = failure === 'disabled'
  const lastExchange = exchanges[exchanges.length - 1]
  const showSuggestions = !disabled && !sending && !draft.trim() && lastExchange?.pathname !== pathname

  // Parent effects run after the Sheet's own, so this wins over its title focus.
  useEffect(() => {
    if (open) composerRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (open) latestRef.current?.scrollIntoView?.({ block: 'start' })
  }, [open, lastExchange?.id])

  function submit(event: FormEvent) {
    event.preventDefault()
    onSend(draft)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    onSend(draft)
  }

  // Closing the Sheet pops its history entry, which would cancel a navigation
  // still in flight. So close only once the target screen has taken over.
  useEffect(() => {
    if (leaving || !followed.current) return
    followed.current = false
    onOpenChange(false)
  }, [leaving, onOpenChange])

  // The open Sheet owns the newest history entry. Replacing it with the target
  // keeps one Back press between the target and this screen.
  function follow(event: MouseEvent, href: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    followed.current = true
    startLeaving(() => {
      if (window.history.state?.uiSheet) router.replace(href)
      else router.push(href)
    })
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Assistant"
      detents={['large']}
      data-testid="assistant-panel"
      footer={(
        <form className={styles.composer} onSubmit={submit}>
          <Textarea
            ref={composerRef}
            label="Your question"
            value={draft}
            rows={2}
            maxLength={ASSISTANT_MAX_MESSAGE_LENGTH}
            readOnly={sending}
            disabled={disabled}
            onChange={event => onDraftChange(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <Button type="submit" block loading={sending} haptic={false}>Send</Button>
        </form>
      )}
    >
      <div className={styles.panel}>
        <p className={styles.screen}>Current screen: {screen.label}</p>
        <p className={styles.notice}>
          Answers may be wrong. Shared with an AI service: record details without names, plus what you type.
        </p>

        <div role="log" aria-live="polite" aria-label="Conversation" className={styles.log}>
          {exchanges.map(exchange => (
            <div key={exchange.id} ref={exchange === lastExchange ? latestRef : undefined} className={styles.exchange}>
              <p className={styles.question}>
                <span className={styles.srOnly}>You asked: </span>
                {exchange.question}
              </p>
              <div className={styles.answer}>
                {paragraphs(exchange.answer.reply).map((part, index) => <p key={index}>{part}</p>)}
              </div>
              {exchange.answer.sources.some(source => isAppPath(source.href)) && (
                <ul className={styles.sources} aria-label="Sources">
                  {exchange.answer.sources.filter(source => isAppPath(source.href)).map((source, index) => (
                    <li key={`${source.href}-${index}`}>
                      <a href={source.href} onClick={event => follow(event, source.href)}>{source.label}</a>
                    </li>
                  ))}
                </ul>
              )}
              {exchange.answer.proposals.some(proposal => isAppPath(proposal.href)) && (
                <div className={styles.proposals}>
                  <p className={styles.proposalsTitle}>Suggested screens. You review and save there.</p>
                  {exchange.answer.proposals.filter(proposal => isAppPath(proposal.href)).map(proposal => (
                    <div key={proposal.id} className={styles.proposal}>
                      <Button
                        href={proposal.href}
                        variant="secondary"
                        block
                        className={styles.wrapping}
                        onClick={event => follow(event, proposal.href)}
                      >
                        {proposal.label}
                      </Button>
                      <p className={styles.description}>{proposal.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <p role="status" className={styles.status}>{sending ? 'Waiting for an answer…' : ''}</p>

        <div role="alert" className={styles.failure}>
          {failure && <p>{FAILURE_COPY[failure]}</p>}
        </div>
        {failure && failure !== 'disabled' && failure !== 'signed_out' && draft.trim() && (
          <Button variant="secondary" block onClick={() => onSend(draft)}>Retry</Button>
        )}

        {showSuggestions && (
          <ul className={styles.suggestions} aria-label="Suggested questions">
            {screen.suggestions.map(suggestion => (
              <li key={suggestion}>
                <Button
                  variant="secondary"
                  block
                  className={styles.wrapping}
                  onClick={() => {
                    onDraftChange(suggestion)
                    onSend(suggestion)
                    composerRef.current?.focus()
                  }}
                >
                  {suggestion}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
