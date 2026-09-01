# Production Legal Package Workflow

This workflow creates documents that can become Posture AI's production legal source after the exact owner and counsel gates are completed. Candidate generation never approves text, populates the production legal catalog, deploys, or activates the one-way legal governance latch.

## Current candidate

- Source: `content/legal/candidates/2026-09-01-us-beta/`
- Signing artifacts: `output/legal/production-candidate/`
- Product scope: invitation-only United States fitness and wellness assessment beta
- Current production catalog: empty and fail-closed

The signing package contains editable DOCX and review PDF versions of Privacy Policy, Terms of Use, Subject Consent, Screening Notice, the Business and Legal Facts Schedule, and the Legal Approval Certificate. DOCX fields are Word content controls. `artifact-manifest.json` binds the exact facts JSON, effective document JSON, facts schedule, and four clean DOCX/PDF pairs; its hash is written into the generated unsigned certificate skeleton.

## Required human workflow

1. The product owner completes every field in the Business and Legal Facts Schedule, including one UTC ISO-8601 legal effective date that is stamped into all four documents, attaches or cites evidence, and signs the owner attestation.
2. Qualified counsel edits the four DOCX documents, resolving every field and legal decision. The clean final text must be reflected back into the structured JSON source; a PDF-only redline is not importable authority.
3. Engineering regenerates the four DOCX/PDF artifacts, facts schedule, artifact manifest, candidate manifest, and unsigned certificate skeleton from the final structured source. Any content edit changes a canonical or artifact hash and invalidates earlier certificate rows.
4. Qualified counsel signs the Legal Approval Certificate that lists the exact four document identities, versions, intended effective dates, canonical hashes, and clean artifact hashes.
5. A named human independently verifies counsel's identity, authority, signature, and returned signed-certificate SHA-256, then completes `approval-receipt.json`.
6. Run the importer. It independently recomputes canonical body hashes, rescans documents and facts for placeholders or engineering scaffolding, rehashes the artifact-manifest bytes and every listed file, and rejects any candidate status, unresolved fact, blank approval, bad signature receipt, body drift, artifact drift, missing kind, or context mismatch.
7. Review the generated `content/legal/documents.ts`, run all legal and application gates, deploy, and perform hosted smoke tests with test mode off.
8. Production legal governance activation remains a separate, explicit owner-authorized operation. Importing documents does not call `public.activate_legal_governance()`.

## Commands

Prepare the structured render model:

```bash
LEGAL_CANDIDATE_GENERATED_AT=<UTC_TIMESTAMP> npm run legal:candidate:prepare
```

Render DOCX artifacts with the pinned project renderer and Python requirements, render them to PDF with the document runtime, then finalize exact hashes:

```bash
npm run legal:candidate:finalize
```

After human approval files are complete, import the exact release:

```bash
npm run legal:import-approved -- "${APPROVED_LEGAL_RELEASE_DIRECTORY}"
```

The checked-in candidate must fail that command until the human gates are complete. Never edit `content/legal/documents.ts` by hand to bypass the importer.

Candidate preparation and finalization also refuse any output directory under `content/legal/`; signing artifacts belong under `output/legal/`. This prevents a render command from writing candidate files into the production catalog source tree.

## Approval directory contract

An approved release directory contains:

- `documents.json`: exactly four `status: approved` runtime documents;
- `candidate-manifest.json`: `status: approved`, zero unresolved facts, exact canonical and artifact hashes;
- `facts.json`: complete owner facts with no placeholder or unresolved value;
- `artifact-manifest.json`: the exact facts, effective JSON, facts-schedule, and clean document artifact hashes;
- `approval-certificate.json`: `status: human_verified`, qualified counsel identity, approval reference, exact four rows, signed certificate hash, and verification fields;
- `approval-receipt.json`: matching release/certificate/signed-file hashes, named verifier, signer-authority confirmation, time, and custody locator.

The importer validates the exact facts/context/document/certificate/receipt chain and writes atomically only after every check passes.
