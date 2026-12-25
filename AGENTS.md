# Agent instructions: posture-ai

Posture and musculoskeletal screening for movement professionals: capture a
client on camera or from photos, extract landmarks with MediaPipe, score them
with a deterministic engine, then build exercise programs, workouts and reports.
Athletes, coach-invited or self-directed, use the training side (`/train`).

It is a **screening tool, not a medical diagnosis**. No ML scores posture (the
only model is the landmark detector), and engine thresholds are mostly
engineering defaults, not validated clinical cut-points (see `docs/RUNBOOK.md`,
"Known limitations").

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, Zod,
Supabase (Auth, Postgres, RLS, Storage), MediaPipe Tasks Vision, Vitest,
Playwright. Deployed on Vercel. `mobile/` is a separate Expo app with its own
`AGENTS.md` and lockfile. `app_spec.txt`, `.zeroforge/` and `PROJECT.md` are
historical or generated descriptions; the code wins where they differ.

## Where code lives

| Path | What |
|---|---|
| `app/` | Pages and route handlers (`app/api/**/route.ts`) |
| `proxy.ts` | Request gate: auth, admission, CSP (Next 16 name for middleware) |
| `components/` | Shared UI; reuse `components/ui` and `components/array` |
| `lib/auth`, `lib/supabase` | Admission gate; server and service-role clients |
| `lib/pose`, `lib/capture` | Landmark detection, photo quality, capture helpers |
| `packages/posture-engine/` | Scoring engine (`@posture-ai/engine`), pure TypeScript |
| `lib/findings`, `lib/scoring` | Finding rows and grade display |
| `lib/program`, `lib/workout` | Priorities, exercise programs, workout sessions |
| `lib/training/` | Strength training: contracts, engine, persistence, offline |
| `lib/reports`, `lib/pdf` | Report data and PDFs |
| `lib/consent`, `lib/legal`, `lib/privacy` | Consent, legal documents, erasure |
| `lib/assistant/` | In-app assistant, see `docs/ASSISTANT.md` |
| `content/` | Exercise, muscle, legal and report copy |
| `supabase/` | Local config, migrations, pgTAP tests, email templates |
| `e2e/`, `scripts/` | Playwright specs; tooling and generators |
| `DESIGN.md` | Binding design contract for any UI change |

## Data flow

1. `app/assessments/new` captures views; `lib/pose` produces landmarks in the
   browser and `lib/capture` checks photo quality.
2. `POST /api/assessments` validates frames (`lib/validation/frames`), applies
   the practitioner gate, rate limit, consent and age rules, then calls
   `assessPosture` from the engine.
3. `lib/findings/buildFindingRow` turns results into `assessment_findings` rows.
   Capture photos upload afterwards through the `capture-images` route.
4. `app/assessments/[id]` shows findings; report export, workout preview and
   workout creation require practitioner approval. `POST /api/workouts` builds from stored
   findings (`lib/workout/buildSessionFromAssessment`).

## Invariants

- **Every practitioner route**: `auth.getUser()` (401), then
  `practitionerGate(supabase, user.id)` from `lib/auth/requirePractitioner`
  (AAL2, active practitioner, BAA and legal acceptance). Prototype operation
  skips only the paperwork checks, never authentication or ownership.
- **Service-role client** (`createSupabaseServiceClient`) bypasses RLS. Server
  only, after authentication, and every query filters by
  `practitioner_id` (also on joined parents). Never accept an owner id from the
  request body. `app/api/captures/[id]/image/route.ts` is a good model.
- **Training routes** (`app/api/training/`) mostly use `trainingRequestContext` in
  `lib/training/persistence/request-context.ts` (athlete or practitioner, AAL2);
  database RPCs enforce ownership. Never take an actor id from the request.
  Invitation completion and privacy erasure have their own checks; read them.
- **Deleted clients** (`deleted_at`) are invisible everywhere. **Archived
  clients** (`archived_at`) get no new records or public exposure. Filter both
  where they apply; database guards back this up.
- **Migrations are forward-only.** Never edit an applied file; add a new one.
  A merge does not migrate production: the cloud step in `docs/RUNBOOK.md`
  ("Migrations") is mandatory and owner-run. See `supabase/AGENTS.md`.
- **Screening vocabulary** in all user-facing text: no diagnos\*, treat\*,
  cure\*, patient\* or prescri\* (negated disclaimers are the exception).
  Enforced by `content/*.test.ts` and `lib/ui-vocabulary.test.ts`. No em dashes
  in new UI copy. Do not draw SVG or invent icons; reuse existing components.
- **Deterministic scoring.** Same landmarks, same result. See
  `packages/posture-engine/AGENTS.md`. The exercise-to-finding ledger in
  `docs/coherence-debt.md` is enforced by tests.
- **Legal and clinician gates.** `activate_legal_governance()` is a one-way,
  owner-only latch: never call it. The clinician review gate was removed on
  2026-10-01; content is served unreviewed and provenance says so. Never write
  copy or data that claims clinical review or legal approval.
- `POSTURE_TEST_MODE_ENABLED` is for tests only, never production.
- The repository is public: no secrets, personal data, names or machine paths.

## Generated files (change the source, then regenerate)

| File | Regenerate with |
|---|---|
| `content/index.ts` | `node scripts/generate-content-index.mjs` |
| Muscle KB seed migration | `npx vite-node scripts/generate-muscle-seed.ts > supabase/migrations/<ts>_<name>.sql` (new file) |
| `content/clinical-content-inventory.json` | `npx vite-node --config vitest.config.ts scripts/generate-clinical-content-inventory.ts --write` |
| Production-readiness manifest, source inventory and checker hashes | `node scripts/generate-production-readiness-inventory.mjs --write` (after e2e or Playwright config changes) |
| `packages/posture-engine/golden/baseline.json` | `npm run golden -- --accept` (only for an intended engine change; review the diff) |
| `public/mediapipe/wasm/` (ignored) | `node scripts/copy-mediapipe-wasm.mjs` (runs before dev and build) |
| `public/muscle-viewer/`, `muscleIds.generated.json` | `npm run sync:muscle-viewer` (needs a sibling `muscle-viewer` checkout and pnpm) |

## Commands

Use Node 22 (`.nvmrc`, same major as CI).

```bash
npm ci
cp .env.example .env.local          # fill in local Supabase values
npx supabase start                  # Docker; applies all migrations
npx supabase status -o env          # URL and keys for .env.local
npm run dev
npx vitest run lib/consent/record.test.ts     # one file
npx vitest run -t "name of the test"          # by test name
npm run test:e2e -- e2e/health.spec.ts        # one spec; needs the local stack
```

`.env.local` must point at the local stack for development. `npm run test` is
watch mode. `npm run qa:seed` seeds synthetic data into the local stack.

### Running Supabase on other ports

The defaults (`supabase/config.toml`, 543xx) often collide with other projects.
Edit `project_id` and every `port`, `shadow_port` and `inspector_port` in that
file locally (also the auth `site_url` and redirect URLs if the app port
changes), run `npx supabase start`, and point `.env.local` at the new API port.
**Do not commit the edit**; restore it when done. `npm run test:e2e` reads
`supabase status`, so it follows. `npm run qa:seed` hardcodes 54321 and 54322
and will not. `E2E_PORT` moves the Playwright web server (default 3100).

## Before a pull request

CI (`.github/workflows/ci.yml`) runs, in order:

```bash
npm run lint
npm run typecheck
npm run lint:vocab
npm run readiness:inventory
npm run reliability:check
npx vitest run
npm test -w @posture-ai/engine
npm run golden
npm run build
```

It also runs Playwright (`npm run test:e2e`, suites picked by `E2E_SUITE`),
`npm run test:critical-contracts` (needs the local stack; includes
`npx supabase test db`), `npm run calibrate:check`, and in `performance.yml`
`npm run performance:budgets:check`. While iterating, run the focused tests;
run the gates your change touches before opening the PR. UI changes need the
affected e2e spec, including `e2e/a11y.spec.ts`. Use a feature branch and
conventional commits.

## Needs the owner

Anything touching production (Vercel deploys and env vars, cloud migrations,
hosted Auth settings, practitioner access changes), releases (merging is not
deploying), legal activation, new paid services or provider keys (including
enabling the assistant), physical-device evidence, and clinical or legal
sign-off.

## `docs/evidence/**` is opt-in

That directory holds the literature reviews backing the engine's degree thresholds and the
muscle-link confidence gradings. It is the densest biomedical text in this repo, and models
that run a life-sciences safety classifier over the request context will usually refuse and
fall back when it is loaded.

Read a single file when you need to verify a single citation. Do **not** bulk-load the
directory or sweep it in repo-wide searches. To summarize it, dispatch a subagent and take
its report rather than pulling the raw text into your own context.

See `docs/evidence/README.md` for what maps to what, and why a `low` confidence tier is a
finding rather than a gap.

## Where else to look

- `docs/RUNBOOK.md`: environment variables, deploys, migrations, security.
- `docs/ASSISTANT.md`: the in-app assistant.
- `docs/coherence-debt.md`: the exercise-to-finding coherence ledger and its gate.
- `e2e/README.md`: Playwright setup.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
