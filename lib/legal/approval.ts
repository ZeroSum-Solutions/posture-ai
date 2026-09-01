import { canonicalLegalDocumentText, computeLegalDocumentHash } from './catalog'
import {
  LEGAL_CONTEXT_BY_KIND,
  type LegalChangeKind,
  type LegalDocumentKind,
  type LegalDocumentVersion,
} from './types'

const GOVERNED_KINDS = Object.freeze([
  'privacy',
  'terms',
  'subject_consent',
  'screening_notice',
] as const satisfies readonly LegalDocumentKind[])

type ApprovalDocumentBinding = {
  kind: LegalDocumentKind
  id: string
  version: string
  effectiveAt: string
  audience: LegalDocumentVersion['context']['audience']
  bodySha256: string
  supersedesId: string | null
  changeFromPrior: LegalChangeKind
  cleanDocxSha256: string
  cleanPdfSha256: string
}

export type LegalCandidateManifest = {
  schemaVersion: 1
  releaseId: string
  status: 'candidate' | 'approved'
  generatedAt: string
  sourceCommit: string
  factsSha256: string
  artifactManifestSha256: string
  unresolvedFactKeys: string[]
  documents: ApprovalDocumentBinding[]
}

export type LegalApprovalCertificate = {
  schemaVersion: 1
  certificateId: string
  approvalReference: string
  status: 'awaiting_signature' | 'signed_pending_human_verification' | 'human_verified'
  approvedAt: string
  counsel: { name: string; title: string; organization: string }
  context: { jurisdiction: 'US'; locale: 'en-US'; productScope: 'us_fitness_wellness_assessment_beta_v1' }
  factsSha256: string
  artifactManifestSha256: string
  documents: ApprovalDocumentBinding[]
  signedCertificatePdfSha256: string
  signatureMethod: string
  signedArtifactLocator: string
  verifiedBy: string
  verifiedAt: string
}

export type LegalApprovalReceipt = {
  schemaVersion: 1
  releaseId: string
  certificateId: string
  signedCertificatePdfSha256: string
  verifiedBy: string
  verifiedAt: string
  signerAuthorityVerified: boolean
  custodyLocator: string
}

export type ApprovedLegalRelease = {
  documents: LegalDocumentVersion[]
  manifest: LegalCandidateManifest
  certificate: LegalApprovalCertificate
  receipt: LegalApprovalReceipt
}

export type LegalApprovalFailureCode =
  | 'release_not_approved'
  | 'unresolved_facts'
  | 'certificate_not_verified'
  | 'governed_kinds_mismatch'
  | 'body_hash_mismatch'
  | 'placeholder_content'
  | 'certificate_document_mismatch'
  | 'approval_receipt_mismatch'
  | 'invalid_approval_metadata'

export class LegalApprovalError extends Error {
  constructor(public readonly code: LegalApprovalFailureCode, message: string) {
    super(message)
    this.name = 'LegalApprovalError'
  }
}

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function sha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function isoTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(value)
    && Number.isFinite(Date.parse(value))
}

function exactKinds(values: readonly { kind: LegalDocumentKind }[]): boolean {
  if (values.length !== GOVERNED_KINDS.length) return false
  const kinds = new Set(values.map((value) => value.kind))
  return GOVERNED_KINDS.every((kind) => kinds.has(kind))
}

function bindingKey(binding: ApprovalDocumentBinding): string {
  return JSON.stringify({
    kind: binding.kind,
    id: binding.id,
    version: binding.version,
    effectiveAt: binding.effectiveAt,
    audience: binding.audience,
    bodySha256: binding.bodySha256,
    supersedesId: binding.supersedesId,
    changeFromPrior: binding.changeFromPrior,
    cleanDocxSha256: binding.cleanDocxSha256,
    cleanPdfSha256: binding.cleanPdfSha256,
  })
}

function documentBinding(document: LegalDocumentVersion, manifest: ApprovalDocumentBinding): ApprovalDocumentBinding {
  return {
    kind: document.kind,
    id: document.id,
    version: document.version,
    effectiveAt: document.effectiveAt ?? '',
    audience: document.context.audience,
    bodySha256: document.bodySha256,
    supersedesId: document.supersedesId,
    changeFromPrior: document.changeFromPrior,
    cleanDocxSha256: manifest.cleanDocxSha256,
    cleanPdfSha256: manifest.cleanPdfSha256,
  }
}

const FORBIDDEN_PLACEHOLDER = /\[\[UNRESOLVED:|\{\{[^{}]+\}\}|\b(?:TBD|TODO)\b|\bto be attached\b|\bwill be completed\b|\bbefore counsel approval\b/i

export function containsForbiddenLegalScaffolding(value: string): boolean {
  return FORBIDDEN_PLACEHOLDER.test(value)
}

export function validateApprovedLegalRelease(release: ApprovedLegalRelease): LegalDocumentVersion[] {
  const { documents, manifest, certificate, receipt } = release
  if (manifest.status !== 'approved') {
    throw new LegalApprovalError('release_not_approved', 'The legal release manifest is not approved.')
  }
  if (manifest.unresolvedFactKeys.length > 0) {
    throw new LegalApprovalError('unresolved_facts', `Unresolved legal facts: ${manifest.unresolvedFactKeys.join(', ')}.`)
  }
  if (certificate.status !== 'human_verified') {
    throw new LegalApprovalError('certificate_not_verified', 'The counsel certificate is not human verified.')
  }
  if (!exactKinds(documents) || !exactKinds(manifest.documents) || !exactKinds(certificate.documents)) {
    throw new LegalApprovalError('governed_kinds_mismatch', 'The release must contain exactly one of each governed document kind.')
  }
  if (
    !nonBlank(manifest.releaseId)
    || !/^[a-f0-9]{40}$/.test(manifest.sourceCommit)
    || !sha256(manifest.factsSha256)
    || !isoTimestamp(manifest.generatedAt)
    || !nonBlank(certificate.certificateId)
    || !nonBlank(certificate.approvalReference)
    || !isoTimestamp(certificate.approvedAt)
    || !isoTimestamp(certificate.verifiedAt)
    || !nonBlank(certificate.counsel.name)
    || !nonBlank(certificate.counsel.title)
    || !nonBlank(certificate.counsel.organization)
    || !sha256(certificate.signedCertificatePdfSha256)
    || !nonBlank(certificate.signatureMethod)
    || !nonBlank(certificate.signedArtifactLocator)
    || !nonBlank(certificate.verifiedBy)
  ) {
    throw new LegalApprovalError('invalid_approval_metadata', 'The release approval metadata is incomplete or malformed.')
  }
  if (
    certificate.factsSha256 !== manifest.factsSha256
    || certificate.artifactManifestSha256 !== manifest.artifactManifestSha256
    || !sha256(manifest.artifactManifestSha256)
    || certificate.context.jurisdiction !== 'US'
    || certificate.context.locale !== 'en-US'
    || certificate.context.productScope !== 'us_fitness_wellness_assessment_beta_v1'
  ) {
    throw new LegalApprovalError('certificate_document_mismatch', 'The certificate facts or legal context does not match the release.')
  }
  if (
    receipt.releaseId !== manifest.releaseId
    || receipt.certificateId !== certificate.certificateId
    || receipt.signedCertificatePdfSha256 !== certificate.signedCertificatePdfSha256
    || receipt.verifiedBy !== certificate.verifiedBy
    || receipt.verifiedAt !== certificate.verifiedAt
    || receipt.custodyLocator !== certificate.signedArtifactLocator
    || receipt.signerAuthorityVerified !== true
  ) {
    throw new LegalApprovalError('approval_receipt_mismatch', 'The approval receipt is not bound to the verified counsel certificate.')
  }

  for (const document of documents) {
    if (containsForbiddenLegalScaffolding(canonicalLegalDocumentText(document))) {
      throw new LegalApprovalError('placeholder_content', `Legal document ${document.id} contains unresolved placeholder content.`)
    }
    if (document.bodySha256 !== computeLegalDocumentHash(document)) {
      throw new LegalApprovalError('body_hash_mismatch', `Legal document ${document.id} does not match its canonical text hash.`)
    }
    if (
      document.status !== 'approved'
      || document.counselApprovalRef !== certificate.approvalReference
      || !document.effectiveAt
      || !isoTimestamp(document.effectiveAt)
      || JSON.stringify(document.context) !== JSON.stringify(LEGAL_CONTEXT_BY_KIND[document.kind])
      || !canonicalLegalDocumentText(document).trim()
    ) {
      throw new LegalApprovalError('certificate_document_mismatch', `Legal document ${document.id} is not eligible for certificate binding.`)
    }
    const manifestBinding = manifest.documents.find((binding) => binding.kind === document.kind)
    const certificateBinding = certificate.documents.find((binding) => binding.kind === document.kind)
    if (
      !manifestBinding
      || !certificateBinding
      || !sha256(manifestBinding.cleanDocxSha256)
      || !sha256(manifestBinding.cleanPdfSha256)
      || bindingKey(documentBinding(document, manifestBinding)) !== bindingKey(manifestBinding)
      || bindingKey(manifestBinding) !== bindingKey(certificateBinding)
    ) {
      throw new LegalApprovalError('certificate_document_mismatch', `Legal document ${document.id} does not match its manifest and certificate rows.`)
    }
  }
  return documents
}
