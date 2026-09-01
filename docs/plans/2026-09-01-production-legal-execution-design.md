# Production Legal Execution Package - Design

**Date:** 2026-09-01
**Status:** Approved for implementation by product owner instruction
**Scope:** US, English, invitation-only fitness/wellness assessment beta

## Outcome

Produce a counsel-signable legal packet and a deterministic import path that can publish the exact approved text into Posture AI without letting engineering drafts become production legal copy.

The current production catalog remains empty until a human completes the approval certificate. Generating or signing a candidate packet does not activate the production legal catalog or the one-way database governance latch.

## Constraints

- Do not invent the legal operator name, legal address, privacy contact, governing law, retention periods, vendor posture, or counsel opinion.
- Do not treat an engineering draft as legal advice or approval.
- Preserve the existing four document kinds and legal contexts: Privacy Policy, Terms of Use, Subject Consent, and Screening Notice.
- Preserve canonical SHA-256 hashing, counsel approval references, effective dates, acceptance evidence, and fail-closed production resolution.
- Keep the supplied annotated packet as source material only; it is not effective and is not imported.

## Package Structure

The generated packet contains:

1. Four clean production-candidate documents in editable DOCX and review PDF formats.
2. A Business and Legal Facts Schedule containing every unresolved owner/counsel decision as an explicit fillable field.
3. An Approval Certificate binding the final document IDs, versions, contexts, effective dates, canonical hashes, files, counsel references, and signatures.
4. A machine-readable candidate manifest whose unresolved values are explicit and whose status is `candidate`.
5. A signing README that explains the counsel workflow, exact-hash rule, and production import command.

Each legal document is usable as a production source after counsel edits it, the final canonical source is regenerated, and the completed Approval Certificate matches the exact final hashes. Candidate headers say that the document is not effective until approved and activated.

## Canonical Source and Hashing

The canonical source is structured JSON using the repository's `LegalDocumentVersion` section model. The canonical text is computed only through `canonicalLegalDocumentText`; no PDF or DOCX byte hash substitutes for the application content hash.

The candidate manifest separately records:

- canonical application body SHA-256;
- DOCX file SHA-256;
- PDF file SHA-256;
- document metadata and legal context;
- unresolved fact keys;
- approval state.

This separation prevents Word/PDF metadata changes from silently changing the text the app presents.

## Import Contract

The importer accepts a completed approval manifest and candidate source directory. It must fail unless:

- all four governed kinds are present exactly once;
- every candidate placeholder has been resolved;
- every document is marked `approved`;
- document IDs and versions are unique and bounded;
- effective timestamps are valid and not blank;
- counsel approval references are non-empty;
- approval certificate signatory fields and signed date are non-empty;
- canonical hashes recompute exactly;
- declared file hashes match the actual artifacts;
- context, audience, jurisdiction, locale, and product scope match repository constants;
- the resulting production catalog passes existing legal policy resolution.

On success, the importer writes a generated TypeScript catalog for review. It does not call the database activation function, deploy, or mutate a provider.

## Rejection and Recovery

The tools return stable, actionable validation errors and write nothing on failure. Counsel can edit the canonical JSON or DOCX, regenerate artifacts, and produce a new manifest. Any content edit invalidates the earlier hashes and requires a new completed certificate.

## Verification

- Unit tests cover missing approvals, placeholders, bad hashes, context drift, duplicate kinds, and a valid import.
- Generated DOCX files are rendered page-by-page and visually inspected.
- Generated PDFs are rendered page-by-page and visually inspected.
- The candidate manifest and approval workflow receive independent security/legal-boundary review.
