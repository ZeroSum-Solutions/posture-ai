# Solo Synthetic Staging Access - Implementation Plan

> Execute test-first. The lane must use only local services and synthetic data; do not point it at production or weaken admission controls.

**Goal:** Make a production-built, synthetic Posture AI environment easy for one owner to prepare, sign into, exercise, and use for feedback.

**Architecture:** A guarded orchestrator starts local Supabase, applies migrations, seeds deterministic synthetic records, builds the app, and writes a mode-0600 access card. Existing invitation, AAL2, organization, and legal-fixture flows stay intact. Authenticated feedback uses a new RLS-protected table and minimal UI.

**Tech:** Next.js, Supabase CLI/Postgres, TypeScript, Vitest, Playwright.

---

### Task 1: Formalize environment and access-card contracts

**Files:**
- Create: `lib/staging/environment.ts`
- Create: `lib/staging/environment.test.ts`
- Create: `scripts/solo-staging.ts`
- Create: `scripts/solo-staging.test.ts`
- Modify: `.gitignore`
- Modify: `package.json`

1. Write failing tests for loopback-only endpoints, production refusal, required synthetic marker, secret-redacted output, and mode-0600 access-file creation.
2. Implement the smallest classifier and `prepare/status/start/stop/reset` command surface.
3. Prove refusal with a non-loopback URL and success with controlled temporary inputs.

### Task 2: Adapt the deterministic seed for one owner

**Files:**
- Modify: `scripts/qa-seed.ts`
- Modify: `scripts/qa-seed.test.ts` or add focused seed contract tests
- Modify: `e2e/helpers/practitioner-auth.ts` only if required

1. Write failing tests for the reserved owner identity, deterministic record counts, no real-data domains, and safe credential handling.
2. Implement a single clearly labeled owner account while retaining representative synthetic data breadth.
3. Run the seed twice and prove idempotence.

### Task 3: Add authenticated feedback capture

**Files:**
- Create: `supabase/migrations/*_product_feedback.sql`
- Create: `lib/feedback/schema.ts`
- Create: `lib/feedback/schema.test.ts`
- Create: `app/api/feedback/route.ts`
- Create: `app/api/feedback/route.test.ts`
- Create: `app/feedback/page.tsx`
- Create: `app/feedback/page.test.tsx`
- Modify: application navigation/settings as appropriate

1. Write failing validation and authorization tests.
2. Add the RLS-protected schema and route.
3. Add an accessible feedback form and owner list.
4. Verify success, validation, unauthenticated, and database-error states.

### Task 4: Make the synthetic lane unmistakable

**Files:**
- Create: `components/SyntheticEnvironmentBanner.tsx`
- Create: `components/SyntheticEnvironmentBanner.test.tsx`
- Modify: `app/layout.tsx`
- Modify: `app/auth/sign-in/page.tsx`
- Create: `docs/qa/SOLO_SYNTHETIC_STAGING.md`

1. Write failing rendering tests for non-production-only visibility and clear login copy.
2. Add a persistent synthetic-data banner and concise sign-in guidance.
3. Document the one-command path and recovery steps.

### Task 5: Run the production-like QA loop

1. Start local Supabase, apply migrations, seed twice, and build the production bundle.
2. Run focused tests, typecheck, lint, full tests, and critical contracts.
3. Browser-test sign-in through MFA and legal acceptance, representative product routes, feedback submission/list, mobile viewport, and logout/login recovery.
4. Capture screenshots and command receipts under the goal proof directory.
5. Run independent review and security validation before the release-ready checkpoint; an earlier verified work checkpoint may be used to establish an immutable scan range.
