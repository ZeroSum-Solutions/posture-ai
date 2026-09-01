import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { canonicalLegalDocumentText } from '../../lib/legal/catalog'
import type { LegalApprovalCertificate, LegalCandidateManifest } from '../../lib/legal/approval'
import type { LegalDocumentKind, LegalDocumentVersion } from '../../lib/legal/types'

const KINDS = ['privacy', 'terms', 'subject_consent', 'screening_notice'] as const satisfies readonly LegalDocumentKind[]
const FILE_BY_KIND: Readonly<Record<LegalDocumentKind, string>> = {
  privacy: 'privacy.json',
  terms: 'terms.json',
  subject_consent: 'subject-consent.json',
  screening_notice: 'screening-notice.json',
}

type FactsFile = {
  schemaVersion: 1
  releaseId: string
  status: string
  launchBoundary: string
  facts: Record<string, string | null>
  attestation: Record<string, string | null>
}

export type CandidateRenderModel = {
  schemaVersion: 1
  releaseId: string
  status: 'candidate'
  generatedAt: string
  sourceCommit: string
  launchBoundary: string
  facts: FactsFile
  factsSha256: string
  unresolvedFactKeys: string[]
  documents: LegalDocumentVersion[]
}

type PrepareCandidateOptions = {
  releaseDirectory: string
  outputDirectory: string
  sourceCommit: string
  generatedAt: string
}

export type LegalArtifactManifest = {
  schemaVersion: 1
  releaseId: string
  factsSha256: string
  documentsJsonSha256: string
  files: Array<{ name: string; sha256: string }>
}

function sha(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

function placeholderKeys(documents: readonly LegalDocumentVersion[]): string[] {
  const keys = new Set<string>()
  const pattern = /\{\{([A-Z0-9_]+)\}\}/g
  for (const document of documents) {
    for (const match of canonicalLegalDocumentText(document).matchAll(pattern)) keys.add(match[1].toLowerCase())
  }
  return [...keys]
}

function assertSafeOutputDirectory(outputDirectory: string): void {
  const productionLegalRoot = resolve(process.cwd(), 'content/legal')
  const target = resolve(outputDirectory)
  const fromProductionLegalRoot = relative(productionLegalRoot, target)
  if (fromProductionLegalRoot === '' || (!fromProductionLegalRoot.startsWith('..') && !isAbsolute(fromProductionLegalRoot))) {
    throw new Error('Candidate output directory must not be the production legal catalog or any path inside content/legal.')
  }
}

export async function prepareCandidateRelease(options: PrepareCandidateOptions): Promise<CandidateRenderModel> {
  assertSafeOutputDirectory(options.outputDirectory)
  if (!/^[a-f0-9]{40}$/.test(options.sourceCommit)) throw new Error('sourceCommit must be a 40-character lowercase SHA-1.')
  const facts = await readJson<FactsFile>(join(options.releaseDirectory, 'facts.json'))
  const rawDocuments = await Promise.all(KINDS.map((kind) => (
    readJson<LegalDocumentVersion>(join(options.releaseDirectory, 'documents', FILE_BY_KIND[kind]))
  )))
  const effectiveAt = facts.facts.legal_effective_at?.trim() || null
  const documents = rawDocuments.map((document) => ({
    ...document,
    effectiveAt,
    bodySha256: sha(canonicalLegalDocumentText(document)),
  }))
  const unresolved = new Set([
    ...Object.entries(facts.facts).filter(([, value]) => !value?.trim()).map(([key]) => key),
    ...Object.entries(facts.attestation).filter(([, value]) => !value?.trim()).map(([key]) => `attestation.${key}`),
    ...placeholderKeys(documents),
  ])
  const model: CandidateRenderModel = {
    schemaVersion: 1,
    releaseId: facts.releaseId,
    status: 'candidate',
    generatedAt: options.generatedAt,
    sourceCommit: options.sourceCommit,
    launchBoundary: facts.launchBoundary,
    facts,
    factsSha256: sha(canonicalJson(facts)),
    unresolvedFactKeys: [...unresolved].sort(),
    documents,
  }
  await mkdir(options.outputDirectory, { recursive: true })
  await writeFile(join(options.outputDirectory, 'render-model.json'), `${JSON.stringify(model, null, 2)}\n`, 'utf8')
  await writeFile(join(options.outputDirectory, 'documents.json'), `${JSON.stringify(documents, null, 2)}\n`, 'utf8')
  await writeFile(join(options.outputDirectory, 'facts.json'), `${JSON.stringify(facts, null, 2)}\n`, 'utf8')
  return model
}

export async function finalizeCandidateManifest(outputDirectory: string): Promise<LegalCandidateManifest> {
  assertSafeOutputDirectory(outputDirectory)
  const model = await readJson<CandidateRenderModel>(join(outputDirectory, 'render-model.json'))
  const documents = await Promise.all(model.documents.map(async (document) => ({
    kind: document.kind,
    id: document.id,
    version: document.version,
    effectiveAt: document.effectiveAt ?? '',
    audience: document.context.audience,
    bodySha256: document.bodySha256,
    supersedesId: document.supersedesId,
    changeFromPrior: document.changeFromPrior,
    cleanDocxSha256: sha(await readFile(join(outputDirectory, `${document.kind}.docx`))),
    cleanPdfSha256: sha(await readFile(join(outputDirectory, `${document.kind}.pdf`))),
  })))
  const boundArtifactNames = [
    ...model.documents.flatMap((document) => [`${document.kind}.docx`, `${document.kind}.pdf`]),
    'business-and-legal-facts-schedule.docx',
    'business-and-legal-facts-schedule.pdf',
    'documents.json',
    'facts.json',
  ].sort()
  const artifactManifest: LegalArtifactManifest = {
    schemaVersion: 1,
    releaseId: model.releaseId,
    factsSha256: model.factsSha256,
    documentsJsonSha256: sha(await readFile(join(outputDirectory, 'documents.json'))),
    files: await Promise.all(boundArtifactNames.map(async (name) => ({
      name,
      sha256: sha(await readFile(join(outputDirectory, name))),
    }))),
  }
  const artifactManifestBytes = `${JSON.stringify(artifactManifest, null, 2)}\n`
  await writeFile(join(outputDirectory, 'artifact-manifest.json'), artifactManifestBytes, 'utf8')
  const artifactManifestSha256 = sha(artifactManifestBytes)
  const manifest: LegalCandidateManifest = {
    schemaVersion: 1,
    releaseId: model.releaseId,
    status: 'candidate',
    generatedAt: model.generatedAt,
    sourceCommit: model.sourceCommit,
    factsSha256: model.factsSha256,
    artifactManifestSha256,
    unresolvedFactKeys: model.unresolvedFactKeys,
    documents,
  }
  await writeFile(join(outputDirectory, 'candidate-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  const certificate: LegalApprovalCertificate = {
    schemaVersion: 1,
    certificateId: `pai-legal-approval-${model.releaseId}`,
    approvalReference: '',
    status: 'awaiting_signature',
    approvedAt: '',
    counsel: { name: '', title: '', organization: '' },
    context: { jurisdiction: 'US', locale: 'en-US', productScope: 'us_fitness_wellness_assessment_beta_v1' },
    factsSha256: model.factsSha256,
    artifactManifestSha256,
    documents: documents.map((document) => ({ ...document })),
    signedCertificatePdfSha256: '',
    signatureMethod: '',
    signedArtifactLocator: '',
    verifiedBy: '',
    verifiedAt: '',
  }
  await writeFile(join(outputDirectory, 'approval-certificate.json'), `${JSON.stringify(certificate, null, 2)}\n`, 'utf8')
  const artifactNames = (await readdir(outputDirectory))
    .filter((name) => name.endsWith('.docx') || name.endsWith('.pdf'))
    .sort()
  const checksumLines = await Promise.all(artifactNames.map(async (name) => (
    `${sha(await readFile(join(outputDirectory, name)))}  ${name}`
  )))
  await writeFile(join(outputDirectory, 'SHA256SUMS.txt'), `${checksumLines.join('\n')}\n`, 'utf8')
  return manifest
}
