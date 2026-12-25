import { NextResponse } from 'next/server'
import { practitionerGate } from '@/lib/auth/requirePractitioner'
import { serverClinicalContentAccessForPractitioner } from '@/lib/clinical-content/database'
import { hashUser, logEvent } from '@/lib/log'
import { enforceRateLimitStrict } from '@/lib/rate-limit'
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/lib/supabase/server'
import { runAssistant } from './agent.server'
import { assistantConfiguration } from './config.server'
import { buildAgentContext } from './context.server'
import { assistantRequestSchema } from './contracts'

const ROUTE = 'POST /api/assistant'
const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' }
export const ASSISTANT_TIMEOUT_MS = 25_000

function failure(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status, headers: NO_STORE })
}

/** Message content is never logged. */
export async function handleAssistantRequest(
  request: Request,
  dependencies: { readonly fetch?: typeof fetch; readonly timeoutMs?: number } = {},
): Promise<NextResponse> {
  const configuration = assistantConfiguration()
  if (!configuration) return failure(404, 'Not found')

  const db = await createSupabaseServerClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return failure(401, 'Unauthorized')
  const gate = await practitionerGate(db, user.id)
  if (gate) {
    gate.headers.set('Cache-Control', NO_STORE['Cache-Control'])
    return gate
  }
  const userHash = hashUser(user.id)
  const log = (outcome: 'ok' | 'client_error' | 'server_error' | 'rate_limited', status: number, detailCode?: string) =>
    logEvent({ route: ROUTE, outcome, status, userHash, detailCode })

  const service = createSupabaseServiceClient()
  const allowed = await enforceRateLimitStrict(service, { route: 'assistant', userId: user.id, limit: 20, windowSeconds: 60 })
    && await enforceRateLimitStrict(service, { route: 'assistant_daily', userId: user.id, limit: 200, windowSeconds: 86_400 })
  if (!allowed) {
    log('rate_limited', 429)
    return failure(429, 'Too many requests. Try again later.')
  }

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return failure(400, 'Invalid JSON body')
  }
  const parsed = assistantRequestSchema.safeParse(raw)
  if (!parsed.success) {
    log('client_error', 400)
    return failure(400, 'Check the message and try again.')
  }

  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('assistant_timeout'))
    }, dependencies.timeoutMs ?? ASSISTANT_TIMEOUT_MS)
  })
  const work = async () => {
    const access = await serverClinicalContentAccessForPractitioner(user.id)
    const context = await buildAgentContext({ db, practitionerId: user.id, pathname: parsed.data.page.pathname, access })
    return runAssistant({
      request: parsed.data,
      context,
      configuration,
      fetch: dependencies.fetch ?? fetch,
      signal: controller.signal,
    })
  }
  try {
    const response = await Promise.race([work(), deadline])
    log('ok', 200)
    return NextResponse.json(response, { headers: NO_STORE })
  } catch {
    log('server_error', 502, controller.signal.aborted ? 'assistant_timeout' : 'assistant_failed')
    return failure(502, 'The assistant could not answer just now. Try again.')
  } finally {
    clearTimeout(timer)
  }
}
