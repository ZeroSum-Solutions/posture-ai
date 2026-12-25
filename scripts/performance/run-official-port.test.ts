import { createServer, type Server } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const commands: string[] = []
const spawned: string[][] = []
let onBuild = () => {}
let portTaken = () => false

vi.mock('node:child_process', () => ({
  execFileSync: (command: string, args: string[]) => {
    const line = [command, ...args].join(' ')
    commands.push(line)
    if (line === 'npx supabase status -o env') {
      return ['API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'DB_URL'].map(key => `${key}="x"`).join('\n')
    }
    if (line === 'git rev-parse HEAD') return 'a'.repeat(40)
    if (line === 'npx next build') onBuild()
    return ''
  },
  spawn: (_command: string, args: string[]) => {
    spawned.push(args)
    throw new Error('stop after spawn')
  },
}))
vi.mock('node:fs', () => ({ mkdirSync: () => {}, openSync: () => 1, rmSync: () => {}, writeFileSync: () => {} }))
vi.mock('node:net', async importOriginal => {
  const actual = await importOriginal<typeof import('node:net')>()
  const { EventEmitter } = await import('node:events')
  // Stands in for port 3100 so the test never touches the real one.
  const connect = (options: { port: number }) => {
    if (options.port !== 3100) return actual.connect(options)
    const socket = Object.assign(new EventEmitter(), { destroy: () => {} })
    queueMicrotask(() => {
      if (portTaken()) socket.emit('connect')
      else socket.emit('error', Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))
    })
    return socket
  }
  return { ...actual, connect }
})

import { assertPortFree, runPerformance } from './run-official.mjs'

describe('performance runner port ownership', () => {
  let server: Server | undefined

  beforeEach(() => {
    commands.length = 0
    spawned.length = 0
    onBuild = () => {}
    portTaken = () => false
    vi.stubEnv('GITHUB_SHA', 'a'.repeat(40))
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    if (server?.listening) await new Promise(done => server!.close(done))
  })

  it('rejects a port that another process is listening on', async () => {
    server = createServer()
    await new Promise<void>(done => server!.listen(0, '127.0.0.1', done))
    const { port } = server.address() as { port: number }

    await expect(assertPortFree(`http://127.0.0.1:${port}`)).rejects.toThrow(/already in use/)

    await new Promise(done => server!.close(done))
    await expect(assertPortFree(`http://127.0.0.1:${port}`)).resolves.toBeUndefined()
  })

  it('stops before building when the app port is taken', async () => {
    portTaken = () => true

    await expect(runPerformance({ official: false })).rejects.toThrow(/already in use/)

    expect(commands).not.toContain('npx next build')
    expect(spawned).toEqual([])
  })

  it('stops before spawning when the port is taken during the build', async () => {
    let taken = false
    portTaken = () => taken
    onBuild = () => { taken = true }

    await expect(runPerformance({ official: false })).rejects.toThrow(/already in use/)

    expect(spawned).toEqual([])
  })

  it('binds the server to the loopback address it measures', async () => {
    await expect(runPerformance({ official: false })).rejects.toThrow('stop after spawn')

    expect(spawned).toEqual([['next', 'start', '-H', '127.0.0.1', '-p', '3100']])
  })
})
