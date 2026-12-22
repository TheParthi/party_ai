// Runs the backend virtual environment's Python from apps/backend, on Windows, macOS and Linux.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const backend = join(root, 'apps', 'backend')
const python = [join(backend, '.venv', 'Scripts', 'python.exe'), join(backend, '.venv', 'bin', 'python')].find(existsSync)

if (!python) {
  console.error('Backend virtual environment not found. Run: npm run setup:backend')
  process.exit(1)
}
const result = spawnSync(python, process.argv.slice(2), { cwd: backend, stdio: 'inherit' })
process.exit(result.status ?? 1)
