# packages/posture-engine/

- Pure TypeScript: no React, DOM, network, MediaPipe or app (`@/`) imports.
- Deterministic: same frames in, same findings out. No randomness, and no clock
  in scoring (only the `generatedAt` metadata reads it).
- `src/thresholds.ts` is the only scoring authority. Do not change a threshold
  without recording its provenance there.
- Tests: `npm test -w @posture-ai/engine`; typecheck with
  `npm run typecheck -w @posture-ai/engine`.
- Accuracy gate: `npm run golden` (from the repository root) compares against
  `golden/baseline.json`. `npm run golden -- --accept` rewrites it: only for an
  intended change, and review the diff like a snapshot. Never loosen a test or
  fixture to hide drift.
- Stored assessments keep the values they were scored with, so a scoring change
  affects comparisons across time. Call that out in the PR.
