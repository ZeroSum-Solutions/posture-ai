// Resolves the local Supabase stack's URL + keys into E2E_* env vars, then
// runs Playwright. Fails fast with a clear message if the stack is down.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { BUILD_STAMP_PATH, buildEnvironment, buildStamp } from './e2e-build.mjs'

// Playwright's webServer runs `npx next dev`, which does NOT trigger npm
// pre-scripts — copy the self-hosted MediaPipe WASM assets explicitly or
// detection hangs forever in fresh checkouts (CI).
execFileSync('node', ['scripts/copy-mediapipe-wasm.mjs'], { stdio: 'inherit' })

let statusOut
try {
  statusOut = execFileSync('npx', ['supabase', 'status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
} catch {
  console.error('Local Supabase stack is not running. Start it with:\n  npx supabase start')
  process.exit(1)
}

const env = { ...process.env }
for (const line of statusOut.split('\n')) {
  const m = line.match(/^([A-Z_]+)="(.*)"$/)
  if (m) env[`SUPABASE_LOCAL_${m[1]}`] = m[2]
}

env.E2E_SUPABASE_URL = env.SUPABASE_LOCAL_API_URL
env.E2E_SUPABASE_ANON_KEY = env.SUPABASE_LOCAL_ANON_KEY
env.E2E_SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_LOCAL_SERVICE_ROLE_KEY
env.E2E_SUPABASE_DB_URL = env.SUPABASE_LOCAL_DB_URL

if (!env.E2E_SUPABASE_URL || !env.E2E_SUPABASE_ANON_KEY || !env.E2E_SUPABASE_SERVICE_ROLE_KEY || !env.E2E_SUPABASE_DB_URL) {
  console.error('Could not parse API_URL/ANON_KEY/SERVICE_ROLE_KEY from `supabase status -o env`. Output was:\n' + statusOut)
  process.exit(1)
}

// In CI the webServer is `next start` (see playwright.config.ts), so a build
// for this exact stack must exist. ci-e2e-prepare.mjs normally made it already.
if (process.env.CI) {
  const target = { url: env.E2E_SUPABASE_URL, anonKey: env.E2E_SUPABASE_ANON_KEY, serviceRoleKey: env.E2E_SUPABASE_SERVICE_ROLE_KEY }
  const reusable = existsSync(BUILD_STAMP_PATH)
    && readFileSync(BUILD_STAMP_PATH, 'utf8') === buildStamp(env, target)
  if (!reusable) execFileSync('npx', ['next', 'build'], { stdio: 'inherit', env: buildEnvironment(env, target) })
}

const result = spawnSync('npx', ['playwright', 'test', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
})
process.exit(result.status ?? 1)
