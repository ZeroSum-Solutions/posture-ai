import { describe, expect, it } from 'vitest'
import { DeploymentEnvironmentError, validateDeploymentEnvironment } from './environment'

function hostedStaging() {
  return {
    VERCEL_ENV: 'preview',
    POSTURE_DEPLOYMENT_TIER: 'staging',
    POSTURE_TEST_MODE_ENABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: 'https://staging-ref.supabase.co',
    NEXT_PUBLIC_SITE_URL: 'https://staging-posture-ai.vercel.app',
    NEXT_PUBLIC_APP_URL: 'https://staging-posture-ai.vercel.app',
  } satisfies Record<string, string | undefined>
}

describe('validateDeploymentEnvironment', () => {
  it('accepts isolated fixture-enabled hosted staging', () => {
    expect(validateDeploymentEnvironment(hostedStaging())).toEqual({
      tier: 'staging',
      legalDocuments: 'fixture',
      syntheticData: true,
      supabaseHost: 'staging-ref.supabase.co',
      siteOrigin: 'https://staging-posture-ai.vercel.app',
    })
  })

  it.each([
    'POSTURE_TEST_MODE_ENABLED',
    'NEXT_PUBLIC_POSTURE_TEST_MODE',
    'NEXT_PUBLIC_SHOW_UNREVIEWED_CONTENT',
  ])('rejects %s in production', (flag) => {
    expect(() => validateDeploymentEnvironment({
      VERCEL_ENV: 'production',
      POSTURE_DEPLOYMENT_TIER: 'production',
      NEXT_PUBLIC_SUPABASE_URL: 'https://dhrkezfypzutiwtmcmof.supabase.co',
      NEXT_PUBLIC_SITE_URL: 'https://posture-ai-ivory.vercel.app',
      NEXT_PUBLIC_APP_URL: 'https://posture-ai-ivory.vercel.app',
      [flag]: '1',
    })).toThrowError(expect.objectContaining<Partial<DeploymentEnvironmentError>>({ code: 'test_flag_in_production' }))
  })

  it('rejects staging that points at the production Supabase project', () => {
    expect(() => validateDeploymentEnvironment({
      ...hostedStaging(),
      NEXT_PUBLIC_SUPABASE_URL: 'https://dhrkezfypzutiwtmcmof.supabase.co',
    })).toThrowError(expect.objectContaining<Partial<DeploymentEnvironmentError>>({ code: 'production_service_in_staging' }))
  })

  it('rejects staging when site and app origins differ', () => {
    expect(() => validateDeploymentEnvironment({
      ...hostedStaging(),
      NEXT_PUBLIC_APP_URL: 'https://other.example.test',
    })).toThrowError(expect.objectContaining<Partial<DeploymentEnvironmentError>>({ code: 'origin_mismatch' }))
  })

  it('rejects fixture mode without an explicit synthetic deployment tier', () => {
    const environment: Record<string, string | undefined> = { ...hostedStaging() }
    delete environment.POSTURE_DEPLOYMENT_TIER
    expect(() => validateDeploymentEnvironment(environment)).toThrowError(
      expect.objectContaining<Partial<DeploymentEnvironmentError>>({ code: 'synthetic_tier_required' }),
    )
  })

  it('accepts the loopback-only local synthetic lane', () => {
    expect(validateDeploymentEnvironment({
      VERCEL_ENV: 'development',
      POSTURE_DEPLOYMENT_TIER: 'local_synthetic',
      POSTURE_TEST_MODE_ENABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
      NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
    })).toMatchObject({ tier: 'local_synthetic', legalDocuments: 'fixture', syntheticData: true })
  })

  it('rejects a non-loopback service in the local synthetic lane', () => {
    expect(() => validateDeploymentEnvironment({
      VERCEL_ENV: 'development',
      POSTURE_DEPLOYMENT_TIER: 'local_synthetic',
      POSTURE_TEST_MODE_ENABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'https://staging-ref.supabase.co',
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
      NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
    })).toThrowError(expect.objectContaining<Partial<DeploymentEnvironmentError>>({ code: 'local_service_not_loopback' }))
  })
})
