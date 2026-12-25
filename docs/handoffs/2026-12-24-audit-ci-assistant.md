# Audit, fast CI and in-app assistant — 2026-12-24

## Pull requests, in landing order

| PR | What |
|---|---|
| #169 | CI split across parallel runners. Setup steps have time limits. Supabase images come from GHCR. Performance budgets run nightly or on demand. |
| #170 | Bug fixes from the audit. See `docs/qa/BUGLOG.md`. |
| #171 | Read-only in-app assistant, off by default. See `docs/ASSISTANT.md`. |
| #172 | Next.js, sharp and zod updates that clear `npm audit --omit=dev`. |

## Before a production release (needs Devin's approval)

1. Apply the unreleased migrations: `20261008000000_archived_client_write_guards.sql`,
   `20261225000000_consent_link_invalidation.sql` and
   `20261225010000_client_directory_trend_engine_version.sql`.
2. Rebind the clinical content activation. The inventory hash changed, and a mismatch turns
   the governed clinical screens off (`lib/clinical-content/database.ts`).
3. Decide whether to enable the assistant, and with which provider and key.

## Working on CI

- Shards are packed from the seconds in `e2e/shard-timings.json`. Specs missing there count 10 s per test.
- To change a shard count, edit the matrix rows in `.github/workflows/ci.yml`; a test checks each set is complete.
- `webgl-settle` shards do not block merging (#160).
- Ubuntu is pinned to 24.04 because Playwright 1.60 does not support 26.04.
