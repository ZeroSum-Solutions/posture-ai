import { createSupabaseServerClient } from '@/lib/supabase/server'
import { practitionerGate } from '@/lib/auth/requirePractitioner'
import { isNoRows } from '@/lib/api/query-error'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * True only when this signed-in practitioner definitely has no such assessment.
 * Signed-out, gated and server-error cases stay false so the results loader
 * keeps reporting them as what they are.
 */
export async function assessmentIsMissing(id: string): Promise<boolean> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || await practitionerGate(supabase, user.id)) return false
  if (!UUID.test(id)) return true
  const { error } = await supabase
    .from('assessments')
    .select('id, clients!inner(id)')
    .eq('id', id)
    .eq('practitioner_id', user.id)
    .single()
  return isNoRows(error)
}
