import { NextResponse } from 'next/server'
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/lib/supabase/server'
import { practitionerGate } from '@/lib/auth/requirePractitioner'
import { enforceRateLimitStrict } from '@/lib/rate-limit'
import { validateFeedbackSubmission, validateFeedbackTriage } from '@/lib/feedback/schema'
import { validateDeploymentEnvironment, type DeploymentTier } from '@/lib/staging/environment'
import { hashUser, logEvent } from '@/lib/log'

const ROUTE = '/api/feedback'

function deploymentTier(): DeploymentTier {
  if (process.env.POSTURE_DEPLOYMENT_TIER) {
    return validateDeploymentEnvironment(process.env).tier
  }
  return process.env.VERCEL_ENV === 'production' ? 'production' : 'unclassified_nonproduction'
}

async function admittedCaller() {
  const supabase = await createSupabaseServerClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) {
    return { supabase, user: null, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const gate = await practitionerGate(supabase, user.id)
  return { supabase, user, response: gate }
}

export async function POST(request: Request) {
  const caller = await admittedCaller()
  if (caller.response) return caller.response
  const user = caller.user!
  const userHash = hashUser(user.id)
  const service = createSupabaseServiceClient()
  const allowed = await enforceRateLimitStrict(service, {
    route: 'product_feedback_create',
    userId: user.id,
    limit: 12,
    windowSeconds: 60,
  })
  if (!allowed) {
    logEvent({ route: `POST ${ROUTE}`, outcome: 'rate_limited', status: 429, userHash })
    return NextResponse.json({ error: 'Too many feedback submissions. Try again shortly.' }, { status: 429 })
  }

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }
  const feedback = validateFeedbackSubmission(raw)
  if (!feedback.ok) return NextResponse.json({ error: feedback.error }, { status: 422 })

  const { data, error } = await caller.supabase
    .from('product_feedback')
    .upsert({
      practitioner_id: user.id,
      ...feedback.value,
      app_commit: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_PUBLIC_APP_VERSION ?? null,
      environment: deploymentTier(),
      schema_version: 1,
      status: 'new',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'practitioner_id,submission_id' })
    .select('id, created_at')
    .single()

  if (error || !data) {
    logEvent({ route: `POST ${ROUTE}`, outcome: 'server_error', status: 500, userHash, detailCode: 'feedback_write_failed' })
    return NextResponse.json({ error: 'Feedback could not be saved.' }, { status: 500 })
  }
  logEvent({ route: `POST ${ROUTE}`, outcome: 'ok', status: 201, userHash, detailCode: 'feedback_saved' })
  return NextResponse.json({ ok: true, receipt_id: data.id, created_at: data.created_at }, { status: 201 })
}

export async function GET() {
  const caller = await admittedCaller()
  if (caller.response) return caller.response
  const { data, error } = await caller.supabase
    .from('product_feedback')
    .select('id, type, severity, summary, status, route, created_at')
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) return NextResponse.json({ error: 'Feedback queue could not be loaded.' }, { status: 500 })
  return NextResponse.json({ feedback: data ?? [] })
}

export async function PATCH(request: Request) {
  const caller = await admittedCaller()
  if (caller.response) return caller.response
  const user = caller.user!
  const allowed = await enforceRateLimitStrict(createSupabaseServiceClient(), {
    route: 'product_feedback_triage',
    userId: user.id,
    limit: 30,
    windowSeconds: 60,
  })
  if (!allowed) return NextResponse.json({ error: 'Too many updates. Try again shortly.' }, { status: 429 })
  const raw = await request.json().catch(() => null)
  const triage = validateFeedbackTriage(raw)
  if (!triage.ok) return NextResponse.json({ error: triage.error }, { status: 422 })
  const { id, ...updates } = triage.value
  const { data, error } = await caller.supabase
    .from('product_feedback')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, status, priority')
    .single()
  if (error || !data) return NextResponse.json({ error: 'Feedback status could not be saved.' }, { status: 500 })
  return NextResponse.json({ feedback: data })
}
