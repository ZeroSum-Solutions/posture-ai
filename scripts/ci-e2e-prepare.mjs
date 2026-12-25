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
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { BUILD_STAMP_PATH, buildEnvironment, buildStamp } from './e2e-build.mjs'

const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'
const UNUSED_SERVICES = 'studio,inbucket,imgproxy,edge-runtime,logflare,vector,realtime,postgres-meta,supavisor'

export function localSupabaseKey(role) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ iss: 'supabase-demo', role, exp: 1983812996 })}`
  return `${body}.${createHmac('sha256', LOCAL_JWT_SECRET).update(body).digest('base64url')}`
}

function run(label, command, args, env = process.env) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const chunks = []
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (chunk) => chunks.push(chunk))
    child.stderr.on('data', (chunk) => chunks.push(chunk))
    child.on('error', reject)
    child.on('close', (code) => {
      const seconds = Math.round((Date.now() - started) / 1000)
      process.stdout.write(`::group::${label} (${seconds}s, exit ${code})\n${Buffer.concat(chunks)}\n::endgroup::\n`)
      if (code === 0) resolve()
      else reject(new Error(`${label} failed with exit code ${code}`))
    })
  })
}

async function startSupabase() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run(`Start local Supabase, attempt ${attempt}`, 'npx', ['supabase', 'start', '-x', UNUSED_SERVICES])
    } catch (error) {
      if (attempt >= 3) throw error
      await sleep(attempt * 15_000)
    }
  }
}

async function build() {
  const target = {
    url: 'http://127.0.0.1:54321',
    anonKey: localSupabaseKey('anon'),
    serviceRoleKey: localSupabaseKey('service_role'),
  }
  await run('Copy MediaPipe assets', 'node', ['scripts/copy-mediapipe-wasm.mjs'])
  await run('Build the app', 'npx', ['next', 'build'], buildEnvironment(process.env, target))
  writeFileSync(BUILD_STAMP_PATH, buildStamp(process.env, target))
}

async function main() {
  const browsers = process.argv.slice(2)
  if (browsers.length === 0) throw new Error('Name at least one browser to install')
  await Promise.all([
    startSupabase(),
    build(),
    run('Install browsers', 'npx', ['playwright', 'install', '--with-deps', '--only-shell', ...browsers]),
  ])
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) await main()
