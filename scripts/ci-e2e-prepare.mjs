#!/usr/bin/env node
// Runs the three slow CI setup steps at the same time instead of in a row:
// the local Supabase stack, the browser download and the production build.
//
//   node scripts/ci-e2e-prepare.mjs chromium [webkit]
//
// NEXT_PUBLIC_* values are inlined at build time, before the stack is up. The
// Supabase CLI derives its local keys from a fixed, public development secret,
// so they are computed here. run-e2e.mjs compares them with the running stack
// and rebuilds if they ever differ.
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { BUILD_STAMP_PATH, buildEnvironment, buildStamp } from './e2e-build.mjs'

const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'
const UNUSED_SERVICES = 'studio,inbucket,imgproxy,edge-runtime,logflare,vector,realtime,postgres-meta,supavisor'

export function localSupabaseKey(role) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ iss: 'supabase-demo', role, exp: 1983812996 })}`
  return `${body}.${createHmac('sha256', LOCAL_JWT_SECRET).update(body).digest('base64url')}`
}

// Every step here can stall on a registry or mirror, so none may wait forever.
export function run(label, command, args, { env = process.env, limitSeconds = 300 } = {}) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const chunks = []
    // Its own process group, so a timeout also ends the children of `npx`.
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      process.kill(-child.pid, 'SIGKILL')
      // Playwright runs apt through sudo. Root's processes ignore the kill above
      // and would keep the output pipes, and so this step, open.
      if (process.env.CI) spawn('sudo', ['-n', 'kill', '-KILL', '--', `-${child.pid}`], { stdio: 'ignore' }).on('error', () => {})
      child.stdout.destroy()
      child.stderr.destroy()
    }, limitSeconds * 1000)
    child.stdout.on('data', (chunk) => chunks.push(chunk))
    child.stderr.on('data', (chunk) => chunks.push(chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const seconds = Math.round((Date.now() - started) / 1000)
      const result = timedOut ? `stopped at the ${limitSeconds}s limit` : `exit ${code}`
      process.stdout.write(`::group::${label} (${seconds}s, ${result})\n${Buffer.concat(chunks)}\n::endgroup::\n`)
      if (code === 0) resolve()
      else reject(new Error(`${label} failed: ${result}`))
    })
  })
}

// GitHub's registry first: this many runners pulling from the CLI's default
// (public.ecr.aws) at once exceeds its anonymous data limit. The default stays
// as the fallback.
const IMAGE_REGISTRIES = ['ghcr.io', 'public.ecr.aws', 'ghcr.io']

async function startSupabase() {
  for (const [index, registry] of IMAGE_REGISTRIES.entries()) {
    try {
      return await run(`Start local Supabase from ${registry}`, 'npx', ['supabase', 'start', '-x', UNUSED_SERVICES], {
        env: { ...process.env, SUPABASE_INTERNAL_IMAGE_REGISTRY: registry },
        limitSeconds: 180,
      })
    } catch (error) {
      if (index === IMAGE_REGISTRIES.length - 1) throw error
      await run('Clear the partial stack', 'npx', ['supabase', 'stop', '--no-backup'], { limitSeconds: 60 }).catch(() => {})
    }
  }
}

async function installBrowsers(browsers) {
  // The runner image already has every library Chromium needs. Only WebKit has
  // to go through apt, whose mirrors sometimes stall.
  const system = browsers.includes('webkit') ? ['--with-deps'] : []
  const install = (limitSeconds) => run(
    'Install browsers', 'npx', ['playwright', 'install', ...system, '--only-shell', ...browsers], { limitSeconds },
  )
  try {
    await install(120)
  } catch {
    // Some runners get a trickle from the Azure mirror, and a retry against it is
    // just as slow. Use Ubuntu's own archive; packages already fetched are kept.
    if (system.length > 0) {
      await run('Switch the apt mirror', 'sudo', ['-n', 'sh', '-c', [
        'echo http://archive.ubuntu.com/ubuntu > /etc/apt/apt-mirrors.txt',
        `echo 'Acquire::http::Timeout "20"; Acquire::Retries "3";' > /etc/apt/apt.conf.d/99ci-retries`,
        'dpkg --configure -a',
      ].join(' && ')], { limitSeconds: 60 }).catch(() => {})
    }
    await install(240)
  }
}

async function build() {
  const target = {
    url: 'http://127.0.0.1:54321',
    anonKey: localSupabaseKey('anon'),
    serviceRoleKey: localSupabaseKey('service_role'),
  }
  await run('Copy MediaPipe assets', 'node', ['scripts/copy-mediapipe-wasm.mjs'])
  await run('Build the app', 'npx', ['next', 'build'], { env: buildEnvironment(process.env, target) })
  writeFileSync(BUILD_STAMP_PATH, buildStamp(process.env, target))
}

async function main() {
  const browsers = process.argv.slice(2)
  if (browsers.length === 0) throw new Error('Name at least one browser to install')
  await Promise.all([
    startSupabase(),
    build(),
    installBrowsers(browsers),
  ])
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) await main()
