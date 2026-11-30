import { spawnSync } from 'node:child_process'
import { fixtureDir } from './utils'

// Build the fixture once. Each test then starts its own server with different
// environment variables, which also proves settings are read at runtime.
export default function setup() {
  const result = spawnSync('pnpm', ['exec', 'nuxi', 'build', fixtureDir], { stdio: 'inherit', env: { ...process.env, APP_LOCK_PASSWORD: '' } })
  if (result.status !== 0)
    throw new Error('Fixture build failed')
}
