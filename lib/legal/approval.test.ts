import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { canonicalLegalDocumentText } from './catalog'
import { LEGAL_CONTEXT_BY_KIND, type LegalDocumentVersion } from './types'
import {
  LegalApprovalError,
  validateApprovedLegalRelease,
  type LegalApprovalCertificate,
  type LegalApprovalReceipt,
  type LegalCandidateManifest,
} from './approval'

const kinds = ['privacy', 'terms', 'subject_consent', 'screening_notice'] as const

function sha(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function releaseFixture() {
  const documents = kinds.map((kind): LegalDocumentVersion => {
    const document: LegalDocumentVersion = {
      id: `${kind}-us-beta-2026-09-15`,
      kind,
      version: '2026-09-15.1',
      status: 'approved',
      title: kind.replaceAll('_', ' '),
      context: LEGAL_CONTEXT_BY_KIND[kind],
      effectiveAt: '2026-09-15T17:00:00Z',
      sections: [{ id: 'scope', heading: 'Scope', paragraphs: [`Final ${kind} text.`] }],
      bodySha256: '',
      supersedesId: null,
      changeFromPrior: 'initial',
      acceptanceRequired: kind !== 'screening_notice',
      counselApprovalRef: 'PAI-COUNSEL-2026-09-15',
    }
    return { ...document, bodySha256: sha(canonicalLegalDocumentText(document)) }
  })
  const factsSha256 = sha('approved facts')
  const certificate: LegalApprovalCertificate = {
    schemaVersion: 1,
    certificateId: 'pai-legal-approval-2026-09-15',
    approvalReference: 'PAI-COUNSEL-2026-09-15',
    status: 'human_verified',
    approvedAt: '2026-09-14T17:00:00Z',
    counsel: {
      name: 'Qualified Counsel',
      title: 'Attorney',
      organization: 'Counsel Organization',
    },
    context: {
      jurisdiction: 'US',
      locale: 'en-US',
      productScope: 'us_fitness_wellness_assessment_beta_v1',
    },
    factsSha256,
    artifactManifestSha256: sha('artifact manifest bytes'),
    documents: documents.map((document) => ({
      kind: document.kind,
      id: document.id,
      version: document.version,
      effectiveAt: document.effectiveAt!,
      audience: document.context.audience,
      bodySha256: document.bodySha256,
      supersedesId: document.supersedesId,
      changeFromPrior: document.changeFromPrior,
      cleanDocxSha256: sha(`${document.id}.docx`),
      cleanPdfSha256: sha(`${document.id}.pdf`),
    })),
    signedCertificatePdfSha256: sha('signed certificate bytes'),
    signatureMethod: 'wet_signature_scanned_pdf',
    signedArtifactLocator: 'counsel-vault://posture-ai/2026-09-15',
    verifiedBy: 'Product Owner',
    verifiedAt: '2026-09-14T18:00:00Z',
  }
  const manifest: LegalCandidateManifest = {
    schemaVersion: 1,
    releaseId: '2026-09-15-us-beta',
    status: 'approved',
    generatedAt: '2026-09-14T16:00:00Z',
    sourceCommit: 'a'.repeat(40),
    factsSha256,
    artifactManifestSha256: certificate.artifactManifestSha256,
    unresolvedFactKeys: [],
    documents: certificate.documents.map((document) => ({ ...document })),
  }
  const receipt: LegalApprovalReceipt = {
    schemaVersion: 1,
    releaseId: manifest.releaseId,
    certificateId: certificate.certificateId,
    signedCertificatePdfSha256: certificate.signedCertificatePdfSha256,
    verifiedBy: certificate.verifiedBy,
    verifiedAt: certificate.verifiedAt,
    signerAuthorityVerified: true,
    custodyLocator: certificate.signedArtifactLocator,
  }
  return { documents, certificate, manifest, receipt }
}

describe('validateApprovedLegalRelease', () => {
  it('accepts exactly four certificate-bound approved documents', () => {
    const fixture = releaseFixture()
    expect(validateApprovedLegalRelease(fixture)).toEqual(fixture.documents)
  })

  it('rejects a candidate release before human approval', () => {
    const fixture = releaseFixture()
    fixture.manifest.status = 'candidate'
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'release_not_approved' }),
    )
  })

  it('rejects unresolved business facts', () => {
    const fixture = releaseFixture()
    fixture.manifest.unresolvedFactKeys = ['legal_operator_name']
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'unresolved_facts' }),
    )
  })

  it('rejects signed but not human-verified counsel approval', () => {
    const fixture = releaseFixture()
    fixture.certificate.status = 'signed_pending_human_verification'
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'certificate_not_verified' }),
    )
  })

  it('rejects a body changed after counsel approval', () => {
    const fixture = releaseFixture()
    fixture.documents[0] = {
      ...fixture.documents[0],
      sections: [{ id: 'scope', heading: 'Scope', paragraphs: ['Changed after signature.'] }],
    }
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'body_hash_mismatch' }),
    )
  })

  it('rejects unresolved placeholder text even when the manifest claims no unresolved facts', () => {
    const fixture = releaseFixture()
    const changed = {
      ...fixture.documents[0],
      sections: [{ id: 'scope', heading: 'Scope', paragraphs: ['Final text for {{LEGAL_OPERATOR_NAME}}.'] }],
    }
    fixture.documents[0] = { ...changed, bodySha256: sha(canonicalLegalDocumentText(changed)) }
    fixture.manifest.documents[0] = {
      ...fixture.manifest.documents[0],
      bodySha256: fixture.documents[0].bodySha256,
    }
    fixture.certificate.documents[0] = { ...fixture.manifest.documents[0] }
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'placeholder_content' }),
    )
  })

  it.each([
    'Final terms are TBD.',
    'The provider schedule is to be attached.',
    'This section will be completed before counsel approval.',
  ])('rejects engineering scaffolding that could otherwise become effective: %s', (paragraph) => {
    const fixture = releaseFixture()
    const changed = {
      ...fixture.documents[0],
      sections: [{ id: 'scope', heading: 'Scope', paragraphs: [paragraph] }],
    }
    fixture.documents[0] = { ...changed, bodySha256: sha(canonicalLegalDocumentText(changed)) }
    fixture.manifest.documents[0] = {
      ...fixture.manifest.documents[0],
      bodySha256: fixture.documents[0].bodySha256,
    }
    fixture.certificate.documents[0] = { ...fixture.manifest.documents[0] }

    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'placeholder_content' }),
    )
  })

  it('rejects duplicate or missing governed kinds', () => {
    const fixture = releaseFixture()
    fixture.documents[3] = { ...fixture.documents[3], kind: 'privacy' }
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'governed_kinds_mismatch' }),
    )
  })

  it('rejects a free-form counsel reference that is not bound to the certificate', () => {
    const fixture = releaseFixture()
    fixture.documents[0] = { ...fixture.documents[0], counselApprovalRef: 'PLAUSIBLE-BUT-FABRICATED' }
    expect(() => validateApprovedLegalRelease(fixture)).toThrowError(
      expect.objectContaining<Partial<LegalApprovalError>>({ code: 'certificate_document_mismatch' }),
    )
  })
})
