# QA Loop — Iteration 9 (PASS-09) — Solo Synthetic Staging

**Date:** 2026-09-01  
**Scope:** local production-bundle staging, deterministic synthetic owner data,
password-plus-TOTP access, deployment labeling/health, and authenticated product
feedback  
**Verdict:** **CLEAN FOR THE SCOPED SOLO SYNTHETIC LANE**

## Outcome

The production Next.js bundle now runs against an isolated local Supabase stack
with the complete migration, RLS, Auth, storage, and deterministic QA-data shape.
The disposable owner signs in through the ordinary password and verified TOTP
flow. No authentication or legal gate is bypassed.

At a 390×844 Chromium viewport, the acceptance run reached the dashboard, proved
the synthetic banner and ready health contract, created and listed feedback,
changed its status to triaged, reloaded to prove persistence, signed out, and
signed back in. An anonymous feedback request returned 401, credential-like
feedback returned 422, and the browser console remained clean.

## Defects found and repaired in this pass

- The staging process inherited Vite's nonstandard `NODE_ENV`, which could make
  the production build fail while prerendering the global error page. The lane
  now pins standard `NODE_ENV=production` while retaining the explicit
  `POSTURE_DEPLOYMENT_TIER=local_synthetic` classification.
- The feedback route input used an HTML pattern invalid under modern browsers'
  Unicode-set regex rules. Slash and hyphen are now escaped, with a jsdom
  regression that compiles the exact DOM pattern using the `v` flag.
- The dashboard queried nonexistent practitioner `first_name`/`last_name`
  columns. It now reads the schema-backed `display_name` and derives initials
  from its first and last words.
- Supabase's container ports were initially reachable through the host LAN. The
  runtime's LAN sharing is disabled, loopback remains reachable, and the launcher
  now probes non-loopback addresses and stops/fails closed if ports 54321 or
  54322 are exposed.

## Verification receipts

- Fresh local Supabase migration/reset/seed: pass; the solo-owner profile has 30
  synthetic clients and 40 assessments within the larger empty/typical/heavy QA
  dataset.
- Production Next.js build under the exact synthetic staging environment: pass.
- Owner access card: mode `0600`; credentials were not printed by the project
  launcher.
- Browser: password + verified TOTP, dashboard, sign-out/relogin: pass.
- Health: HTTP 200; database connected; schema ready; tier `local_synthetic`;
  legal documents `fixture`; synthetic data true; no provider or credential
  identity returned.
- Feedback: authenticated create/list/triage/reload: pass; credential-like body
  rejected 422; anonymous request rejected 401.
- Network isolation: loopback API/database reachable; the host's non-loopback
  IPv4 address refused both ports.
- Screenshots: dashboard and feedback queue captured at 390×844.

## Explicit exclusions

- No production Supabase, Auth, storage, DNS, deployment, or real client data was
  accessed or changed.
- Candidate legal documents remain unsigned, unresolved, and non-effective.
  Production legal activation still requires completed owner facts, qualified
  counsel approval/signature, and the fail-closed approved-document import.
- This pass does not close physical iPhone/Android camera, provider backup/PITR,
  clinical-content approval, or any other existing human-governed production
  gate.
