# Production Legal Execution Package - Implementation Plan

> Execute test-first. Keep production `LEGAL_DOCUMENTS` empty until a completed human approval manifest is intentionally imported and reviewed.

**Goal:** Deliver a production-candidate signing packet plus a deterministic, fail-closed approved-document importer.

**Architecture:** Structured JSON is the canonical legal source. A generator renders DOCX/PDF artifacts and a candidate manifest; a separate importer validates completed approvals and emits the production TypeScript catalog. Generation never grants approval, deploys, or activates governance.

**Tech:** TypeScript, Vitest, Node crypto/fs, python-docx/OOXML, LibreOffice/Poppler render QA.

---

### Task 1: Define the candidate and approval schemas

**Files:**
- Create: `lib/legal/approval.ts`
- Create: `lib/legal/approval.test.ts`
- Create: `content/legal/candidates/manifest.json`
- Create: `content/legal/candidates/documents/*.json`

1. Write failing tests for unresolved facts, missing signatures, mismatched hashes, duplicate kinds, and a complete approval.
2. Run the focused test and confirm the expected failures.
3. Implement the smallest typed validator and canonical manifest model.
4. Re-run focused tests and the existing legal suite.

### Task 2: Build deterministic packet generation

**Files:**
- Create: `scripts/generate-legal-execution-package.ts`
- Create: `scripts/generate-legal-execution-package.test.ts`
- Create: `scripts/legal-docx-builder.py`
- Modify: `package.json`

1. Write failing tests for stable filenames, computed hashes, explicit candidate status, and zero unresolved-placeholder leakage into an approved manifest.
2. Implement canonical JSON-to-DOCX/PDF generation and manifest hashing.
3. Generate the four documents, facts schedule, approval certificate, and README under `output/legal/production-candidate/`.
4. Render every DOCX/PDF page and inspect all pages.

### Task 3: Build the approved-document importer

**Files:**
- Create: `scripts/import-approved-legal-documents.ts`
- Create: `scripts/import-approved-legal-documents.test.ts`
- Modify: `package.json`
- Generate only after valid approval: `content/legal/documents.ts`

1. Write failing tests proving candidates, blanks, bad signatures, and hash drift cannot write a catalog.
2. Implement validate-then-atomic-write behavior.
3. Prove a fully populated temporary fixture imports and resolves all four kinds.
4. Prove the checked-in candidate manifest cannot import before human approval.

### Task 4: Document the counsel and release workflow

**Files:**
- Create: `docs/legal/PRODUCTION_LEGAL_PACKAGE.md`
- Modify: `docs/RUNBOOK.md`

1. Document counsel edit, regeneration, approval, hash verification, import review, deploy, hosted smoke, and one-way activation as separate gates.
2. Name the exact commands and rollback boundary.
3. Verify all referenced paths and commands exist.

### Task 5: Verify the legal boundary

1. Run focused legal/importer tests, typecheck, lint, and full test suite.
2. Run independent review against the design and capture proof.
3. Run secret scanning and confirm generated artifacts contain no real personal data or credentials.
