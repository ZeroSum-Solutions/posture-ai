import { createConnection } from 'node:net'
import { networkInterfaces } from 'node:os'

export type SoloStagingAction = 'prepare' | 'start' | 'status' | 'stop'
export type SoloStagingCommand = Readonly<{ command: string; args: readonly string[] }>

export type LocalSupabaseCredentials = Readonly<{ anonKey: string; serviceRoleKey: string }>
export type PortProbe = (address: string, port: number) => Promise<boolean>

export function lanIPv4Addresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address)
}

async function probeTcpPort(address: string, port: number): Promise<boolean> {
  return await new Promise((resolve) => {
    const socket = createConnection({ host: address, port })
    let settled = false
    const finish = (reachable: boolean) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(reachable)
    }
    socket.setTimeout(750)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

export async function assertNoLanPortExposure(
  addresses: readonly string[] = lanIPv4Addresses(),
  ports: readonly number[] = [54321, 54322],
  probe: PortProbe = probeTcpPort,
): Promise<void> {
  for (const address of addresses) {
    for (const port of ports) {
      if (await probe(address, port)) {
        throw new Error(`Local synthetic staging refused LAN-reachable service ${address}:${port}. Disable Docker LAN port sharing and restart the container runtime.`)
      }
    }
  }
}

export function parseLocalSupabaseCredentials(raw: string): LocalSupabaseCredentials {
  const values: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
    if (!match) throw new Error('Local Supabase status returned malformed environment output.')
    const [, key, encoded] = match
    if (key in values) throw new Error(`Local Supabase status returned duplicate ${key}.`)
    try {
      values[key] = encoded.startsWith('"') ? JSON.parse(encoded) as string : encoded.replace(/^'|'$/g, '')
    } catch {
      throw new Error(`Local Supabase status returned malformed ${key}.`)
    }
  }
  if (!values.ANON_KEY || !values.SERVICE_ROLE_KEY || !values.API_URL) {
    throw new Error('Local Supabase status omitted API_URL, ANON_KEY, or SERVICE_ROLE_KEY.')
  }
  const api = new URL(values.API_URL)
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(api.hostname)) {
    throw new Error('Local Supabase status did not resolve to a loopback API.')
  }
  return { anonKey: values.ANON_KEY, serviceRoleKey: values.SERVICE_ROLE_KEY }
}

export function soloStagingEnvironment(credentials?: LocalSupabaseCredentials): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    VERCEL_ENV: 'development',
    POSTURE_DEPLOYMENT_TIER: 'local_synthetic',
    POSTURE_TEST_MODE_ENABLED: '1',
    NEXT_PUBLIC_SHOW_UNREVIEWED_CONTENT: 'false',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    ...(credentials ? {
      NEXT_PUBLIC_SUPABASE_ANON_KEY: credentials.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: credentials.serviceRoleKey,
    } : {}),
    NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000',
    NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
  }
}

export function soloStagingCommandPlan(action: SoloStagingAction): SoloStagingCommand[] {
  if (action === 'prepare') {
    return [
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
    ]
  }
  if (action === 'start') {
    return [{ command: 'npm', args: ['run', 'start', '--', '-H', '127.0.0.1'] }]
  }
  if (action === 'status') return [{ command: 'npx', args: ['supabase', 'status'] }]
  return [{ command: 'npx', args: ['supabase', 'stop'] }]
}
