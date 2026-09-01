export const PRODUCTION_SUPABASE_PROJECT_REF = 'dhrkezfypzutiwtmcmof'

export type DeploymentTier = 'production' | 'staging' | 'local_synthetic' | 'unclassified_nonproduction'

export type DeploymentEnvironmentSummary = Readonly<{
  tier: DeploymentTier
  legalDocuments: 'production' | 'fixture' | 'unavailable'
  syntheticData: boolean
  supabaseHost: string
  siteOrigin: string
}>

export type DeploymentEnvironmentFailureCode =
  | 'test_flag_in_production'
  | 'production_service_in_staging'
  | 'origin_mismatch'
  | 'synthetic_tier_required'
  | 'local_service_not_loopback'
  | 'invalid_environment_url'
  | 'invalid_deployment_tier'

export class DeploymentEnvironmentError extends Error {
  constructor(public readonly code: DeploymentEnvironmentFailureCode, message: string) {
    super(message)
    this.name = 'DeploymentEnvironmentError'
  }
}

type Environment = Readonly<Record<string, string | undefined>>

function exactOrigin(name: string, value: string | undefined): URL {
  if (!value) throw new DeploymentEnvironmentError('invalid_environment_url', `${name} is required.`)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new DeploymentEnvironmentError('invalid_environment_url', `${name} must be a valid URL.`)
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new DeploymentEnvironmentError('invalid_environment_url', `${name} must be an origin-only URL.`)
  }
  return url
}

function loopback(url: URL): boolean {
  return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
}

function fixtureMode(environment: Environment): boolean {
  return environment.POSTURE_TEST_MODE_ENABLED === '1'
}

export function validateDeploymentEnvironment(environment: Environment = process.env): DeploymentEnvironmentSummary {
  const vercelEnvironment = environment.VERCEL_ENV
  const declaredTier = environment.POSTURE_DEPLOYMENT_TIER
  const anyTestFlag = [
    environment.POSTURE_TEST_MODE_ENABLED,
    environment.NEXT_PUBLIC_POSTURE_TEST_MODE,
    environment.NEXT_PUBLIC_SHOW_UNREVIEWED_CONTENT,
  ].some((value) => value === '1')

  if (vercelEnvironment === 'production' && anyTestFlag) {
    throw new DeploymentEnvironmentError('test_flag_in_production', 'Synthetic or unreviewed-content flags are forbidden in production.')
  }
  if (declaredTier && !['production', 'staging', 'local_synthetic'].includes(declaredTier)) {
    throw new DeploymentEnvironmentError('invalid_deployment_tier', `Unknown deployment tier ${declaredTier}.`)
  }
  if (fixtureMode(environment) && declaredTier !== 'staging' && declaredTier !== 'local_synthetic') {
    throw new DeploymentEnvironmentError('synthetic_tier_required', 'Legal fixture mode requires an explicit synthetic deployment tier.')
  }

  const supabase = exactOrigin('NEXT_PUBLIC_SUPABASE_URL', environment.NEXT_PUBLIC_SUPABASE_URL)
  const site = exactOrigin('NEXT_PUBLIC_SITE_URL', environment.NEXT_PUBLIC_SITE_URL)
  const app = exactOrigin('NEXT_PUBLIC_APP_URL', environment.NEXT_PUBLIC_APP_URL)
  if (site.origin !== app.origin) {
    throw new DeploymentEnvironmentError('origin_mismatch', 'NEXT_PUBLIC_SITE_URL and NEXT_PUBLIC_APP_URL must be the same exact origin.')
  }

  if (declaredTier === 'staging') {
    if (vercelEnvironment !== 'preview' || supabase.protocol !== 'https:' || site.protocol !== 'https:') {
      throw new DeploymentEnvironmentError('invalid_environment_url', 'Hosted staging requires Vercel Preview and HTTPS service origins.')
    }
    if (supabase.hostname === `${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`) {
      throw new DeploymentEnvironmentError('production_service_in_staging', 'Staging must not use the production Supabase project.')
    }
    return {
      tier: 'staging',
      legalDocuments: fixtureMode(environment) ? 'fixture' : 'unavailable',
      syntheticData: true,
      supabaseHost: supabase.host,
      siteOrigin: site.origin,
    }
  }

  if (declaredTier === 'local_synthetic') {
    if (vercelEnvironment === 'production' || !loopback(supabase) || !loopback(site) || !loopback(app)) {
      throw new DeploymentEnvironmentError('local_service_not_loopback', 'Local synthetic services must all use loopback origins.')
    }
    return {
      tier: 'local_synthetic',
      legalDocuments: fixtureMode(environment) ? 'fixture' : 'unavailable',
      syntheticData: true,
      supabaseHost: supabase.host,
      siteOrigin: site.origin,
    }
  }

  if (declaredTier === 'production' || vercelEnvironment === 'production') {
    if (declaredTier === 'staging') {
      throw new DeploymentEnvironmentError('invalid_deployment_tier', 'Production cannot declare the staging tier.')
    }
    return {
      tier: 'production',
      legalDocuments: 'production',
      syntheticData: false,
      supabaseHost: supabase.host,
      siteOrigin: site.origin,
    }
  }

  return {
    tier: 'unclassified_nonproduction',
    legalDocuments: 'unavailable',
    syntheticData: false,
    supabaseHost: supabase.host,
    siteOrigin: site.origin,
  }
}
