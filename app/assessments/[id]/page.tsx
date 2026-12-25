import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { currentPractitionerClinicalContentAccess } from '@/lib/clinical-content/current-practitioner'
import { hasCompleteClinicalSurfaces } from '@/lib/clinical-content/surfaces'
import type { ClinicalContentAccess } from '@/lib/clinical-content/policy'
import RouteSkeleton from '../../_components/RouteSkeleton'
import AssessmentOnlyResults from './LazyAssessmentOnlyResults'
import ClinicalAssessmentResults from './ClinicalAssessmentResults'
import { assessmentIsMissing } from './assessmentIsMissing'
import { loadAssessmentResults } from './loadAssessmentResults'

export const dynamic = 'force-dynamic'

export default async function AssessmentResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([currentPractitionerClinicalContentAccess(), params])

  // Must run before anything streams: a loading.tsx or Suspense fallback above
  // this point would commit a 200 status before notFound() could answer 404.
  if (await assessmentIsMissing(id)) notFound()

  return (
    <Suspense fallback={<RouteSkeleton rows={5} />}>
      {hasCompleteClinicalSurfaces(access)
        ? <ClinicalResults id={id} params={params} access={access} />
        : <AssessmentOnlyResults params={params} />}
    </Suspense>
  )
}

async function ClinicalResults({ id, params, access }: {
  id: string
  params: Promise<{ id: string }>
  access: ClinicalContentAccess
}) {
  const initialResult = await loadAssessmentResults(id, access)
  if (!initialResult.ok) return <ClinicalAssessmentResults params={params} />

  return (
    <ClinicalAssessmentResults
      params={params}
      initialAssessmentId={id}
      initialData={initialResult.data}
    />
  )
}
