import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { drainStorageDeletionOutbox, type StorageDeletionSummary } from '@/lib/privacy/storageDeletion'
import { createSupabaseServiceClient } from '@/lib/supabase/server'

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' }
const DRAIN_BATCH = 100
const DRAIN_BUDGET_MS = 40_000
// Leaves headroom over the drain budget for the two database passes before it.
export const maxDuration = 60

// The cron runs once a day, so one run has to clear the backlog. A failed job gets
// a later next_attempt_at, so it is not claimed again within this loop.
async function drainBacklog(
  service: ReturnType<typeof createSupabaseServiceClient>,
): Promise<Omit<StorageDeletionSummary, 'receiptStatus'>> {
  const deadline = Date.now() + DRAIN_BUDGET_MS
  const total = { claimed: 0, completed: 0, pending: 0 }
  let claimFailed = false
  let claimed = 0
  do {
    const batch = await drainStorageDeletionOutbox(service, { limit: DRAIN_BATCH, deadline })
    claimed = batch.claimed
    claimFailed = batch.claimFailed === true
    total.claimed += batch.claimed
    total.completed += batch.completed
    total.pending += batch.pending
  } while (!claimFailed && claimed === DRAIN_BATCH && Date.now() < deadline)
  return claimFailed ? { ...total, claimFailed: true } : total
}

function authorized(req: NextRequest, expected: string) {
  const presented = req.headers.get('authorization')
  if (!presented?.startsWith('Bearer ')) return false
  const left = Buffer.from(presented.slice(7))
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'Privacy maintenance is not configured.' }, { status: 503, headers: NO_STORE })
  }
  if (!authorized(req, secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  }

  const service = createSupabaseServiceClient()
  const { data: reconciliation, error: reconciliationError } = await service.rpc(
    'reconcile_legacy_client_erasures',
    { p_limit: 100 },
  )
  if (reconciliationError || !reconciliation) {
    return NextResponse.json({ error: 'Privacy maintenance did not complete.' }, { status: 500, headers: NO_STORE })
  }
  // Retention first, so the files it enqueues are removed in this same run. A
  // retention failure still drains, and is reported afterwards.
  const { data, error } = await service.rpc('run_approved_privacy_retention', {
    p_now: new Date().toISOString(),
  })
  const storage = await drainBacklog(service)
  if (storage.claimFailed || error || !data) {
    return NextResponse.json({ error: 'Privacy maintenance did not complete.' }, { status: 500, headers: NO_STORE })
  }
  return NextResponse.json({ reconciliation, storage, retention: data }, { headers: NO_STORE })
}
