// Runs every check. Independent checks run side by side, at most three at a time.
// Backend test groups each get their own database, so they cannot affect one another.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const only = process.argv[2] // "backend" | "admin" | undefined
const py = (args, env) => ({ command: process.execPath, args: [join(root, 'infrastructure/scripts/py.mjs'), '-m', ...args], env })
const node = (script, ...args) => ({ command: process.execPath, args: [join(root, 'infrastructure/scripts', script), ...args] })
const admin = (script) => ({ command: `npm run --silent ${script} --workspace @quickassist/admin-panel`, args: [], shell: true })

const integration = join(root, 'apps/backend/tests/integration')
const files = existsSync(integration) ? readdirSync(integration).filter((f) => f.startsWith('test_')).sort() : []
const group = (index) => files.filter((_, i) => i % 2 === index).map((f) => `tests/integration/${f}`)

const checks = [
  { name: 'secret scan', ...node('check-secrets.mjs') },
  { name: 'backend: unit tests', ...py(['pytest', 'tests/unit'], { QA_TEST_DB_SUFFIX: '_unit' }), area: 'backend' },
  { name: 'backend: integration tests A', ...py(['pytest', ...group(0)], { QA_TEST_DB_SUFFIX: '_a' }), area: 'backend' },
  { name: 'backend: integration tests B', ...py(['pytest', ...group(1)], { QA_TEST_DB_SUFFIX: '_b' }), area: 'backend', skip: !group(1).length },
  { name: 'backend: lint', ...py(['ruff', 'check', '.']), area: 'backend' },
  { name: 'backend: format', ...py(['ruff', 'format', '--check', '.']), area: 'backend' },
  { name: 'backend: types', ...py(['mypy', 'app']), area: 'backend' },
  { name: 'shared types', ...node('generate-types.mjs', '--check') },
  { name: 'admin: tests', ...admin('test'), area: 'admin' },
  { name: 'admin: lint', ...admin('lint'), area: 'admin' },
  { name: 'admin: types', ...admin('typecheck'), area: 'admin' },
  { name: 'admin: build', ...admin('build'), area: 'admin' },
].filter((check) => !check.skip && (!only || check.area === only))

const failed = []
function run(check) {
  return new Promise((resolve) => {
    const started = Date.now()
    let output = ''
    const child = spawn(check.command, check.args, { cwd: root, env: { ...process.env, ...check.env }, shell: check.shell })
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('close', (code) => {
      const summary = output.match(/\d+ passed.*|Tests\s+.*\d+ passed.*/g)?.at(-1)?.replace(/\x1b\[\d+m/g, '') ?? ''
      console.log(`${code === 0 ? 'PASS' : 'FAIL'}  ${check.name}  ${((Date.now() - started) / 1000).toFixed(1)}s  ${summary}`)
      if (code !== 0) failed.push({ check, output })
      resolve()
    })
  })
}
const queue = [...checks]
await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await run(queue.shift()) }))
for (const { check, output } of failed) console.log(`\n===== ${check.name}\n${output.slice(-6000)}`)
process.exit(failed.length ? 1 : 0)
