// Runs every check. Independent checks run side by side, at most four at a time.
// Backend test groups each get their own database, so they cannot affect one another.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const areas = ['backend', 'admin', 'website', 'extension', 'desktop']
const only = process.argv[2] // one of the areas, or nothing for every check
if (only && !areas.includes(only)) {
  // Without this a mistyped area ran no check at all and still ended as a pass.
  console.error(`"${only}" is not an area, so nothing was checked. The areas: ${areas.join(', ')}`)
  process.exit(2)
}
const py = (args, env) => ({ command: process.execPath, args: [join(root, 'infrastructure/scripts/py.mjs'), '-m', ...args], env })
const node = (script, ...args) => ({ command: process.execPath, args: [join(root, 'infrastructure/scripts', script), ...args] })
const workspace = (name, area) => (script) => ({ command: `npm run --silent ${script} --workspace @quickassist/${name}`, args: [], shell: true, area })
const admin = workspace('admin-panel', 'admin')
const website = workspace('website', 'website')
const extension = workspace('extension', 'extension')
// The side panel and the window of the Windows application are both built from it.
const assistant = workspace('assistant', ['extension', 'desktop'])
const desktop = workspace('desktop', 'desktop')

const cargo = join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo')

const integration = join(root, 'apps/backend/tests/integration')
const files = existsSync(integration) ? readdirSync(integration).filter((f) => f.startsWith('test_')) : []
// Spread the files over four groups, largest first, so the groups take about the same time.
const groups = Array.from({ length: 4 }, () => ({ size: 0, files: [] }))
for (const { file, size } of files.map((file) => ({ file, size: statSync(join(integration, file)).size })).sort((a, b) => b.size - a.size)) {
  const smallest = groups.reduce((a, b) => (b.size < a.size ? b : a))
  smallest.size += size
  smallest.files.push(`tests/integration/${file}`)
}
const integrationChecks = groups
  .filter((group) => group.files.length)
  .map((group, i) => ({ name: `backend: integration tests ${i + 1}`, ...py(['pytest', ...group.files], { QA_TEST_DB_SUFFIX: `_g${i + 1}` }), area: 'backend' }))

const checks = [
  { name: 'secret scan', ...node('check-secrets.mjs') },
  { name: 'backend: unit tests', ...py(['pytest', 'tests/unit'], { QA_TEST_DB_SUFFIX: '_unit' }), area: 'backend' },
  ...integrationChecks,
  { name: 'backend: lint', ...py(['ruff', 'check', '.']), area: 'backend' },
  { name: 'backend: format', ...py(['ruff', 'format', '--check', '.']), area: 'backend' },
  { name: 'backend: types', ...py(['mypy', 'app']), area: 'backend' },
  { name: 'shared types', ...node('generate-types.mjs', '--check') },
  { name: 'admin: tests', ...admin('test') },
  { name: 'admin: lint', ...admin('lint') },
  { name: 'admin: types', ...admin('typecheck') },
  { name: 'admin: build', ...admin('build') },
  { name: 'website: tests', ...website('test') },
  { name: 'website: lint', ...website('lint') },
  { name: 'website: types', ...website('typecheck') },
  { name: 'website: build', ...website('build') },
  { name: 'extension: tests', ...extension('test') },
  { name: 'extension: lint', ...extension('lint') },
  { name: 'extension: types', ...extension('typecheck') },
  { name: 'extension: build', ...extension('build') },
  { name: 'assistant: lint', ...assistant('lint') },
  { name: 'desktop: tests', ...desktop('test') },
  { name: 'desktop: lint', ...desktop('lint') },
  { name: 'desktop: types', ...desktop('typecheck') },
  // The native part needs Rust, which is only installed where the Windows application is built.
  ...(existsSync(cargo)
    ? [
        { name: 'desktop: native tests', ...desktop('test:native') },
        { name: 'desktop: native lint', ...desktop('lint:native') },
      ]
    : []),
].filter((check) => !only || [check.area].flat().includes(only))

if (!existsSync(cargo) && (!only || only === 'desktop')) console.log('LEFT OUT  desktop: native tests and lint (Rust is not installed, see docs/desktop/packaging.md)')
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
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()) }))
for (const { check, output } of failed) console.log(`\n===== ${check.name}\n${output.slice(-6000)}`)
process.exit(failed.length ? 1 : 0)
