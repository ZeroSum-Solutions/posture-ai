import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { finalizeCandidateManifest, prepareCandidateRelease } from './legal/build-candidate'
import { importApprovedLegalDocuments, verifyPackageArtifacts } from './import-approved-legal-documents'

const releaseSource = join(process.cwd(), 'content/legal/candidates/2026-09-01-us-beta')

describe('importApprovedLegalDocuments', () => {
  it('does not write the production catalog when approval validation fails', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    const destination = join(directory, 'documents.ts')

    await expect(importApprovedLegalDocuments({
      releaseDirectory: join(directory, 'missing-release'),
      destination,
    })).rejects.toThrow()
    await expect(readFile(destination, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('reports candidate status before requiring human-only receipt files', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    const destination = join(directory, 'documents.ts')
    await writeFile(join(directory, 'candidate-manifest.json'), JSON.stringify({ status: 'candidate' }))

    await expect(importApprovedLegalDocuments({
      releaseDirectory: directory,
      destination,
    })).rejects.toMatchObject({ code: 'release_not_approved' })
    await expect(readFile(destination, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('leaves an existing catalog byte-for-byte unchanged when validation fails', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    const destination = join(directory, 'documents.ts')
    const existingCatalog = 'export const LEGAL_DOCUMENTS = Object.freeze([])\n'
    await writeFile(destination, existingCatalog)
    await writeFile(join(directory, 'candidate-manifest.json'), JSON.stringify({ status: 'candidate' }))

    await expect(importApprovedLegalDocuments({ releaseDirectory: directory, destination }))
      .rejects.toMatchObject({ code: 'release_not_approved' })
    expect(await readFile(destination, 'utf8')).toBe(existingCatalog)
  })

  it('rejects an effective documents.json changed after the artifact manifest is finalized', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    await prepareCandidateRelease({
      releaseDirectory: releaseSource,
      outputDirectory: directory,
      sourceCommit: 'c'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })
    const model = JSON.parse(await readFile(join(directory, 'render-model.json'), 'utf8'))
    for (const document of model.documents) {
      await writeFile(join(directory, `${document.kind}.docx`), `${document.kind} docx`)
      await writeFile(join(directory, `${document.kind}.pdf`), `${document.kind} pdf`)
    }
    await writeFile(join(directory, 'business-and-legal-facts-schedule.docx'), 'facts docx')
    await writeFile(join(directory, 'business-and-legal-facts-schedule.pdf'), 'facts pdf')
    const manifest = await finalizeCandidateManifest(directory)
    await writeFile(join(directory, 'documents.json'), '{"tampered":true}\n')

    await expect(verifyPackageArtifacts(directory, manifest)).rejects.toMatchObject({
      code: 'certificate_document_mismatch',
    })
  })

  it('rejects a clean PDF swapped after its hashes are finalized', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    await prepareCandidateRelease({
      releaseDirectory: releaseSource,
      outputDirectory: directory,
      sourceCommit: 'd'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })
    const model = JSON.parse(await readFile(join(directory, 'render-model.json'), 'utf8'))
    for (const document of model.documents) {
      await writeFile(join(directory, `${document.kind}.docx`), `${document.kind} docx`)
      await writeFile(join(directory, `${document.kind}.pdf`), `${document.kind} pdf`)
    }
    await writeFile(join(directory, 'business-and-legal-facts-schedule.docx'), 'facts docx')
    await writeFile(join(directory, 'business-and-legal-facts-schedule.pdf'), 'facts pdf')
    const manifest = await finalizeCandidateManifest(directory)
    await writeFile(join(directory, 'privacy.pdf'), 'swapped after counsel review')

    await expect(verifyPackageArtifacts(directory, manifest)).rejects.toMatchObject({
      code: 'certificate_document_mismatch',
    })
  })

  it('rejects a signed document row that disagrees with the artifact manifest row', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    await prepareCandidateRelease({
      releaseDirectory: releaseSource,
      outputDirectory: directory,
      sourceCommit: 'e'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })
    const model = JSON.parse(await readFile(join(directory, 'render-model.json'), 'utf8'))
    for (const document of model.documents) {
      await writeFile(join(directory, `${document.kind}.docx`), `${document.kind} docx`)
      await writeFile(join(directory, `${document.kind}.pdf`), `${document.kind} pdf`)
    }
    await writeFile(join(directory, 'business-and-legal-facts-schedule.docx'), 'facts docx')
    await writeFile(join(directory, 'business-and-legal-facts-schedule.pdf'), 'facts pdf')
    const manifest = await finalizeCandidateManifest(directory)
    manifest.documents[0] = { ...manifest.documents[0], cleanPdfSha256: 'f'.repeat(64) }

    await expect(verifyPackageArtifacts(directory, manifest)).rejects.toMatchObject({
      code: 'certificate_document_mismatch',
    })
  })

  it('rejects engineering scaffolding stored in a signed facts schedule', async () => {
    const source = await mkdtemp(join(tmpdir(), 'posture-legal-source-'))
    const directory = await mkdtemp(join(tmpdir(), 'posture-legal-import-'))
    await cp(releaseSource, source, { recursive: true })
    const factsPath = join(source, 'facts.json')
    const facts = JSON.parse(await readFile(factsPath, 'utf8'))
    facts.facts.legal_operator_name = 'TBD'
    await writeFile(factsPath, `${JSON.stringify(facts, null, 2)}\n`)
    await prepareCandidateRelease({
      releaseDirectory: source,
      outputDirectory: directory,
      sourceCommit: 'f'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })
    const model = JSON.parse(await readFile(join(directory, 'render-model.json'), 'utf8'))
    for (const document of model.documents) {
      await writeFile(join(directory, `${document.kind}.docx`), `${document.kind} docx`)
      await writeFile(join(directory, `${document.kind}.pdf`), `${document.kind} pdf`)
    }
    await writeFile(join(directory, 'business-and-legal-facts-schedule.docx'), 'facts docx')
    await writeFile(join(directory, 'business-and-legal-facts-schedule.pdf'), 'facts pdf')
    const manifest = await finalizeCandidateManifest(directory)

    await expect(verifyPackageArtifacts(directory, manifest)).rejects.toMatchObject({
      code: 'unresolved_facts',
    })
  })
})
