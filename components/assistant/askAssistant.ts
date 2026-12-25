import {
  ASSISTANT_MAX_HISTORY,
  assistantRequestSchema,
  assistantResponseSchema,
  type AssistantHistoryMessage,
  type AssistantResponse,
} from '@/lib/assistant/contracts'

const HISTORY_CONTENT_LIMIT = 4_000
const REQUEST_TIMEOUT_MS = 60_000

export interface Exchange {
  id: number
  pathname: string
  question: string
  answer: AssistantResponse
}

export type AssistantFailure = 'failed' | 'invalid' | 'rate_limited' | 'disabled' | 'signed_out'

export type AssistantResult =
  | { ok: true; answer: AssistantResponse }
  | { ok: false; failure: AssistantFailure }

export const FAILURE_COPY: Record<AssistantFailure, string> = {
  failed: 'The assistant could not answer. Your text is still here.',
  invalid: 'The reply could not be read. Your text is still here.',
  rate_limited: 'Too many questions just now. Wait a minute, then retry.',
  disabled: 'The assistant is turned off.',
  signed_out: 'Sign in again to use the assistant.',
}

export function historyFor(exchanges: readonly Exchange[]): AssistantHistoryMessage[] {
  return exchanges
    .flatMap(({ question, answer }): AssistantHistoryMessage[] => [
      { role: 'user', content: question },
      { role: 'assistant', content: answer.reply.slice(0, HISTORY_CONTENT_LIMIT) },
    ])
    .slice(-ASSISTANT_MAX_HISTORY)
}

/**
 * The contract only asks for a leading slash, which `//other.example` also has.
 * Links are followed only when they stay inside this app.
 */
export function isAppPath(href: string): boolean {
  const base = 'https://app.invalid'
  try {
    return href.startsWith('/') && new URL(href, base).origin === base
  } catch {
    return false
  }
}

export async function askAssistant(
  input: { message: string; history: AssistantHistoryMessage[]; pathname: string },
  signal: AbortSignal,
): Promise<AssistantResult> {
  const request = assistantRequestSchema.safeParse({
    message: input.message,
    history: input.history,
    page: { pathname: input.pathname },
  })
  if (!request.success) return { ok: false, failure: 'failed' }

  const timeout = new AbortController()
  const abort = () => timeout.abort()
  signal.addEventListener('abort', abort)
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch('/api/assistant', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request.data),
      signal: timeout.signal,
    })
    if (response.status === 429) return { ok: false, failure: 'rate_limited' }
    if (response.status === 404) return { ok: false, failure: 'disabled' }
    if (response.status === 401 || response.status === 403) return { ok: false, failure: 'signed_out' }
    if (!response.ok) return { ok: false, failure: 'failed' }
    const parsed = assistantResponseSchema.safeParse(await response.json().catch(() => null))
    return parsed.success ? { ok: true, answer: parsed.data } : { ok: false, failure: 'invalid' }
  } catch {
    return { ok: false, failure: 'failed' }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}
