// Runs cargo in src-tauri. Usage: node scripts/cargo.mjs test
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { environment } from './toolchain.mjs'

const cwd = fileURLToPath(new URL('../src-tauri', import.meta.url))
const { status, error } = spawnSync('cargo', process.argv.slice(2), { cwd, env: environment, stdio: 'inherit' })
if (error) console.error('Rust was not found. See docs/desktop/packaging.md.')
process.exit(status ?? 1)
