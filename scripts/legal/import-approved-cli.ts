import { resolve } from 'node:path'
import { importApprovedLegalDocuments } from '../import-approved-legal-documents'

const releaseDirectory = process.argv[2]
const destination = process.argv[3] ?? 'content/legal/documents.ts'
if (!releaseDirectory) {
  throw new Error('Usage: import-approved-cli.ts <approved-release-directory> [destination]')
}

await importApprovedLegalDocuments({
  releaseDirectory: resolve(releaseDirectory),
  destination: resolve(destination),
})
