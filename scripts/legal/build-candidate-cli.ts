import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { finalizeCandidateManifest, prepareCandidateRelease } from './build-candidate'

const command = process.argv[2]
const releaseDirectory = resolve(process.argv[3] ?? 'content/legal/candidates/2026-09-01-us-beta')
const outputDirectory = resolve(process.argv[4] ?? 'output/legal/production-candidate')

if (command === 'prepare') {
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  await prepareCandidateRelease({
    releaseDirectory,
    outputDirectory,
    sourceCommit,
    generatedAt: process.env.LEGAL_CANDIDATE_GENERATED_AT ?? new Date().toISOString(),
  })
} else if (command === 'finalize') {
  await finalizeCandidateManifest(outputDirectory)
} else {
  throw new Error('Usage: build-candidate-cli.ts <prepare|finalize> [release-directory] [output-directory]')
}
