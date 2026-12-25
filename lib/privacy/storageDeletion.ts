import type { SupabaseClient } from '@supabase/supabase-js'

// A stalled storage service must not hold a request open: database erasure has
// already committed, and removal is idempotent, so giving up and retrying is safe.
const JOB_TIMEOUT_MS = 5_000
const DRAIN_BUDGET_MS = 20_000

async function removeObject(service: SupabaseClient, job: DeletionJob, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      service.storage.from(job.bucket).remove([job.object_path]).then(result => !result.error),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs) }),
    ])
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

type DeletionJob = {
  id: string
  deletion_receipt_id: string
  bucket: string
  object_path: string
}

export type StorageDeletionSummary = {
  claimed: number
  completed: number
  pending: number
  claimFailed?: true
  receiptStatus?: 'pending' | 'complete'
}

/**
 * Best-effort drain for the durable storage-deletion outbox. Database erasure
 * has already committed before this runs. A provider failure records only a
 * controlled code; the lease expires and a later scheduled run retries it.
 */
export async function drainStorageDeletionOutbox(
  service: SupabaseClient,
  options: { receiptId?: string; limit?: number; deadline?: number } = {},
): Promise<StorageDeletionSummary> {
  const deadline = options.deadline ?? Date.now() + DRAIN_BUDGET_MS
  const { data, error } = await service.rpc('claim_privacy_storage_deletions', {
    p_limit: options.limit ?? 25,
    p_receipt_id: options.receiptId ?? null,
  })
  if (error || !Array.isArray(data)) {
    return { claimed: 0, completed: 0, pending: 1, claimFailed: true }
  }

  const jobs = data as DeletionJob[]
  let completed = 0
  let pending = 0

  for (const job of jobs) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      // Out of time. The 5-minute claim lease returns this job to the queue.
      pending += 1
      continue
    }
    const succeeded = await removeObject(service, job, Math.min(JOB_TIMEOUT_MS, remaining))

    const { data: recorded, error: recordError } = await service.rpc(
      'complete_privacy_storage_deletion',
      {
        p_job_id: job.id,
        p_succeeded: succeeded,
        p_error_code: succeeded ? null : 'storage_delete_failed',
      },
    )
    if (succeeded && !recordError && recorded === true) completed += 1
    else pending += 1
  }

  if (options.receiptId) {
    const { data: receipt } = await service
      .from('client_deletion_log')
      .select('external_deletion_status')
      .eq('id', options.receiptId)
      .maybeSingle()
    const receiptStatus = receipt?.external_deletion_status === 'complete' ? 'complete' : 'pending'
    return { claimed: jobs.length, completed, pending, receiptStatus }
  }

  return { claimed: jobs.length, completed, pending }
}
