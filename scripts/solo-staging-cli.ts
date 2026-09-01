import { spawnSync } from 'node:child_process'
import {
  assertNoLanPortExposure,
  parseLocalSupabaseCredentials,
  soloStagingCommandPlan,
  soloStagingEnvironment,
  type SoloStagingAction,
} from './solo-staging'

const action = process.argv[2] as SoloStagingAction | undefined
if (!action || !['prepare', 'start', 'status', 'stop'].includes(action)) {
  throw new Error('Usage: solo-staging-cli.ts <prepare|start|status|stop>')
}

let environment = soloStagingEnvironment()

function loadRunningCredentials() {
  const status = spawnSync('npx', ['supabase', 'status', '-o', 'env'], {
    cwd: process.cwd(),
    env: environment,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (status.error) throw status.error
  if (status.status !== 0) throw new Error('Could not read the running local Supabase credentials.')
  environment = soloStagingEnvironment(parseLocalSupabaseCredentials(status.stdout))
}

if (action === 'start') {
  loadRunningCredentials()
  await assertNoLanPortExposure()
}
for (const step of soloStagingCommandPlan(action)) {
  const result = spawnSync(step.command, [...step.args], {
    cwd: process.cwd(),
    env: environment,
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
  if (action === 'prepare' && step.args[0] === 'supabase' && step.args[1] === 'start') {
    loadRunningCredentials()
    try {
      await assertNoLanPortExposure()
    } catch (error) {
      spawnSync('npx', ['supabase', 'stop'], {
        cwd: process.cwd(),
        env: environment,
        stdio: 'ignore',
      })
      throw error
    }
  }
}
