# Posture AI production legal candidate

These are real counsel-editable candidate documents, not effective legal documents. They are designed to become the exact production source after the required facts, edits, signatures, hashes, and release gates are complete.

Start here:

1. Complete and sign `business-and-legal-facts-schedule.docx`, including the single intended legal effective date in UTC ISO-8601 form.
2. Give counsel the four legal DOCX files, the completed facts schedule, `artifact-manifest.json`, `candidate-manifest.json`, and `legal-approval-certificate.docx`.
3. Have counsel return clean final DOCX text plus the signed certificate binding the exact IDs, versions, effective dates, body hashes, and artifact hashes.
4. Have a named human verify counsel's authority/signature and record the signed certificate PDF SHA-256.
5. Regenerate after every counsel edit. The generated certificate skeleton must carry the exact `artifact-manifest.json` hash before counsel signs it, then use the approved importer described in `docs/legal/PRODUCTION_LEGAL_PACKAGE.md`.

The `SHA256SUMS.txt` file verifies all six DOCX and six PDF artifacts. The production catalog remains empty until the approved importer succeeds. Do not activate production governance from this folder.
