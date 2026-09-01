import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { prepareCandidateRelease, finalizeCandidateManifest } from './build-candidate'

const releaseDirectory = join(process.cwd(), 'content/legal/candidates/2026-09-01-us-beta')

describe('legal candidate builder', () => {
  it('derives four canonical hashes and reports every unresolved fact', async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'posture-legal-candidate-'))
    const model = await prepareCandidateRelease({
      releaseDirectory,
      outputDirectory,
      sourceCommit: 'a'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })

    expect(model.documents.map((document) => document.kind).sort()).toEqual([
      'privacy', 'screening_notice', 'subject_consent', 'terms',
    ])
    expect(model.documents.every((document) => /^[a-f0-9]{64}$/.test(document.bodySha256))).toBe(true)
    expect(model.unresolvedFactKeys).toContain('legal_operator_name')
    expect(model.status).toBe('candidate')
    const onDisk = JSON.parse(await readFile(join(outputDirectory, 'render-model.json'), 'utf8'))
    expect(onDisk.releaseId).toBe('2026-09-01-us-beta')
  })

  it('binds generated DOCX and PDF file hashes without granting approval', async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'posture-legal-candidate-'))
    await prepareCandidateRelease({
      releaseDirectory,
      outputDirectory,
      sourceCommit: 'b'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })
    const model = JSON.parse(await readFile(join(outputDirectory, 'render-model.json'), 'utf8'))
    for (const document of model.documents) {
      await writeFile(join(outputDirectory, `${document.kind}.docx`), `${document.kind} docx`)
      await writeFile(join(outputDirectory, `${document.kind}.pdf`), `${document.kind} pdf`)
    }
    await writeFile(join(outputDirectory, 'business-and-legal-facts-schedule.docx'), 'facts docx')
    await writeFile(join(outputDirectory, 'business-and-legal-facts-schedule.pdf'), 'facts pdf')
    const manifest = await finalizeCandidateManifest(outputDirectory)

    expect(manifest.status).toBe('candidate')
    expect(manifest.documents).toHaveLength(4)
    expect(manifest.documents.every((document) => /^[a-f0-9]{64}$/.test(document.cleanDocxSha256))).toBe(true)
    expect(manifest.documents.every((document) => /^[a-f0-9]{64}$/.test(document.cleanPdfSha256))).toBe(true)
    expect(manifest.artifactManifestSha256).toMatch(/^[a-f0-9]{64}$/)
    const certificate = JSON.parse(await readFile(join(outputDirectory, 'approval-certificate.json'), 'utf8'))
    expect(certificate.status).toBe('awaiting_signature')
    expect(certificate.artifactManifestSha256).toBe(manifest.artifactManifestSha256)
    expect(certificate.documents).toEqual(manifest.documents)
    const sums = await readFile(join(outputDirectory, 'SHA256SUMS.txt'), 'utf8')
    expect(sums).toContain('privacy.docx')
    expect(sums).toContain('privacy.pdf')
    expect(sums.trim().split('\n')).toHaveLength(10)
  })

  it('stamps every document effectiveAt from the owner facts schedule', async () => {
    const source = await mkdtemp(join(tmpdir(), 'posture-legal-source-'))
    const outputDirectory = await mkdtemp(join(tmpdir(), 'posture-legal-candidate-'))
    await cp(releaseDirectory, source, { recursive: true })
    const factsPath = join(source, 'facts.json')
    const facts = JSON.parse(await readFile(factsPath, 'utf8'))
    facts.facts.legal_effective_at = '2026-09-15T17:00:00Z'
    await writeFile(factsPath, `${JSON.stringify(facts, null, 2)}\n`)

    const model = await prepareCandidateRelease({
      releaseDirectory: source,
      outputDirectory,
      sourceCommit: 'd'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })

    expect(model.documents.map((document) => document.effectiveAt)).toEqual([
      '2026-09-15T17:00:00Z',
      '2026-09-15T17:00:00Z',
      '2026-09-15T17:00:00Z',
      '2026-09-15T17:00:00Z',
    ])
  })

  it('refuses a candidate output path inside the production legal catalog path', async () => {
    await expect(prepareCandidateRelease({
      releaseDirectory,
      outputDirectory: join(process.cwd(), 'content/legal/documents.ts/candidate-output'),
      sourceCommit: 'e'.repeat(40),
      generatedAt: '2026-09-01T18:00:00Z',
    })).rejects.toThrow('production legal catalog')
  })
})
