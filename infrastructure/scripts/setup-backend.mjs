// Creates apps/backend/.venv and installs the locked dependencies.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const backend = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'backend')
const windows = process.platform === 'win32'
const venvPython = windows ? join(backend, '.venv', 'Scripts', 'python.exe') : join(backend, '.venv', 'bin', 'python')

function run(command, args) {
  const { status } = spawnSync(command, args, { cwd: backend, stdio: 'inherit' })
  if (status !== 0) process.exit(status ?? 1)
}

if (!existsSync(venvPython)) {
  if (windows) run('py', ['-3.12', '-m', 'venv', '.venv'])
  else run('python3.12', ['-m', 'venv', '.venv'])
}
run(venvPython, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', 'requirements.lock', '-r', 'requirements-dev.lock'])
console.log('Backend environment ready.')
