import { notFound, redirect } from 'next/navigation'
import { practitionerGate } from '@/lib/auth/requirePractitioner'
import { isUuid } from '@/lib/clients/fields'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import EditClientPageClient from './EditClientPageClient'

export default async function EditClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth/sign-in')

  // A gated practitioner keeps the client-side path and its existing handling.
  if (!await practitionerGate(supabase, user.id)) {
    const { data, error } = await supabase
      .from('clients')
      .select('id')
      .eq('id', id)
      .eq('practitioner_id', user.id)
      .is('archived_at', null)
      .is('deleted_at', null)
      .maybeSingle()
    // Archived and erased records are readable under RLS, so refuse them here.
    if (!error && !data) notFound()
  }

  return <EditClientPageClient />
}
