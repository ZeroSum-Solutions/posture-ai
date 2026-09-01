import { describe, expect, it, vi } from 'vitest'
import {
  assertNoLanPortExposure,
  parseLocalSupabaseCredentials,
  soloStagingCommandPlan,
  soloStagingEnvironment,
} from './solo-staging'

describe('solo synthetic staging orchestrator', () => {
  it('prepares local Supabase, deterministic data, and a production build in order', () => {
    expect(soloStagingCommandPlan('prepare')).toEqual([
      {
        command: 'npx',
        args: [
          'supabase', 'start', '--exclude',
          'edge-runtime,imgproxy,logflare,mailpit,postgres-meta,realtime,studio,supavisor,vector',
        ],
      },
      { command: 'npx', args: ['supabase', 'db', 'reset'] },
      { command: 'npm', args: ['run', 'qa:seed'] },
      { command: 'npm', args: ['run', 'build'] },
    ])
  })

  it('uses only loopback services and explicitly labels fixture mode', () => {
    expect(soloStagingEnvironment()).toMatchObject({
      NODE_ENV: 'production',
      VERCEL_ENV: 'development',
      POSTURE_DEPLOYMENT_TIER: 'local_synthetic',
      POSTURE_TEST_MODE_ENABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
      NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
    })
    expect(soloStagingEnvironment()).not.toHaveProperty('SUPABASE_SERVICE_ROLE_KEY')
    expect(soloStagingEnvironment()).not.toHaveProperty('NEXT_PUBLIC_SUPABASE_ANON_KEY')
  })

  it('loads local runtime keys from status output without accepting a remote API', () => {
    expect(parseLocalSupabaseCredentials([
      'API_URL="http://127.0.0.1:54321"',
      'ANON_KEY="local-anon"',
      'SERVICE_ROLE_KEY="local-service"',
    ].join('\n'))).toEqual({ anonKey: 'local-anon', serviceRoleKey: 'local-service' })
    expect(() => parseLocalSupabaseCredentials([
      'API_URL="https://production.example.test"',
      'ANON_KEY="remote-anon"',
      'SERVICE_ROLE_KEY="remote-service"',
    ].join('\n'))).toThrow(/loopback/)
  })

  it('starts the already-built app on loopback without a development server', () => {
    expect(soloStagingCommandPlan('start')).toEqual([
      { command: 'npm', args: ['run', 'start', '--', '-H', '127.0.0.1'] },
    ])
  })

  it('fails closed when a local service port is reachable through a LAN address', async () => {
    const closedProbe = vi.fn(async () => false)
    await expect(assertNoLanPortExposure(['192.168.1.25'], [54321, 54322], closedProbe)).resolves.toBeUndefined()
    expect(closedProbe).toHaveBeenCalledTimes(2)

    const exposedProbe = vi.fn(async (_address: string, port: number) => port === 54321)
    await expect(assertNoLanPortExposure(['192.168.1.25'], [54321, 54322], exposedProbe)).rejects.toThrow(/LAN-reachable/)
  })
})
