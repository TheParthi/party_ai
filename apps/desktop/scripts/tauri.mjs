// Runs the Tauri command line with the toolchain on PATH. Usage: node scripts/tauri.mjs build
// With QA_SIGN_THUMBPRINT set, everything that is packaged is signed with that certificate.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { environment } from './toolchain.mjs'

const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
const cwd = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
if (process.env.QA_SIGN_THUMBPRINT && ['build', 'bundle'].includes(args[0])) {
  const signCommand = { cmd: 'powershell', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('sign.ps1', import.meta.url)), '%1'] }
  args.push('--config', JSON.stringify({ bundle: { windows: { signCommand } } }))
}
const { status } = spawnSync(process.execPath, [cli, ...args], { cwd, env: environment, stdio: 'inherit' })
process.exit(status ?? 1)
