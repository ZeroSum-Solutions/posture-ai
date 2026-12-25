import { createHash } from 'node:crypto'

export const BUILD_STAMP_PATH = '.next/e2e-build-stamp'

const siteUrl = (env) => `http://127.0.0.1:${env.E2E_PORT ?? '3100'}`

/** NEXT_PUBLIC_* values are inlined into client bundles and the CSP connect-src at build time. */
export function buildEnvironment(env, { url, anonKey, serviceRoleKey }) {
  return {
    ...env,
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
    POSTURE_TEST_MODE_ENABLED: '1',
    // All seeded muscle-KB content is clinically unreviewed; production builds
    // hide it unless this flag is set, and muscle-kb/unreviewed-content/a11y
    // specs depend on it rendering.
    NEXT_PUBLIC_SHOW_UNREVIEWED_CONTENT: '1',
    // Keep equal to the playwright.config.ts webServer origin so invitation
    // links stay local.
    NEXT_PUBLIC_SITE_URL: siteUrl(env),
  }
}

/** Identifies the inlined values, so a build is reused only for the stack it was made for. */
export function buildStamp(env, { url, anonKey }) {
  return createHash('sha256').update(JSON.stringify([url, anonKey, siteUrl(env)])).digest('hex')
}
