# Solo Synthetic Staging Access - Design

**Date:** 2026-09-01
**Status:** Approved for implementation by product owner instruction
**Operator:** One solo owner; no team-account workflow is required

## Outcome

Provide one obvious, secure path for the owner to run and enter a production-like Posture AI environment populated only with deterministic synthetic data, then capture product feedback and bug reports inside the app.

This is an isolated testing lane, not production. It must not share production Auth, database rows, storage, legal activation state, or real subject data.

## Chosen Boundary

The initial deliverable is a reproducible local production bundle using local Supabase, a Next.js production build, production migrations/RLS, legal test fixtures, and deterministic synthetic records. This boundary can be promoted to a separately provisioned hosted staging project later without changing the application contracts.

No production project is reused. No public signup is added. MFA, active-practitioner checks, organization checks, RLS, and legal acceptance remain enforced.

## Owner Entry Experience

One command prepares the lane and prints a short access card containing:

- local application URL;
- owner email;
- synthetic-data label;
- exact next step for password and MFA;
- commands to start, stop, reset, and verify the environment.

Secrets are not committed. Any generated password or TOTP secret is written to a gitignored owner-only local access file with mode `0600`; normal console output shows the file path, not the secret values. The sign-in page identifies the environment as synthetic staging and links to the owner quickstart.

## Synthetic Data Contract

The seed is deterministic and local-only. It contains synthetic practitioners, subjects, captures, assessments, findings, programs, workouts, ratings, and audit evidence. It uses reserved `.test` identities and a visible `SYNTHETIC TEST DATA` environment marker.

The seeder aborts unless every configured service endpoint is loopback. A reset deletes only tagged synthetic records in the isolated local database.

## Feedback Contract

Authenticated owner feedback is stored in a dedicated table protected by RLS. A compact in-app form supports:

- category: bug, usability, idea, or other;
- severity: blocking, major, minor, or note;
- summary and details;
- current route and application version captured automatically;
- optional reproduction steps.

The UI confirms submission and exposes a simple owner-only feedback list. It stores no screenshots or subject media in this iteration.

## Hosted Promotion Boundary

A hosted lane requires a distinct Supabase project and distinct deployment environment with synthetic fixtures explicitly enabled. Provider creation, DNS, and remote Auth mutations are separate external operations. They are not simulated against production and are not prerequisites for completing the local production-like lane.

## Verification

- Unit and integration tests cover environment classification, local-only refusal, access-card secret redaction, feedback validation, authentication, and RLS migration structure.
- Build and full tests run with production code paths.
- Browser QA covers sign-in, MFA, onboarding/legal fixture acceptance, dashboard, representative records, feedback submission, mobile layout, and error states.
- A security review confirms no bypass of MFA, invitations, legal gates, or production isolation.
