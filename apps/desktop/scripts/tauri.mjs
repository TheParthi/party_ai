// Runs the Tauri command line with the toolchain on PATH. Usage: node scripts/tauri.mjs build
// With QA_SIGN_THUMBPRINT set, everything that is packaged is signed with that certificate.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { environment } from './toolchain.mjs'

const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
const cwd = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
if (process.env.QA_SIGN_THUMBPRINT && ['build', 'bundle'].includes(args[0])) {
  const signCommand = { cmd: 'powershell', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('sign.ps1', import.meta.url)), '%1'] }
  args.push('--config', JSON.stringify({ bundle: { windows: { signCommand } } }))
}
const env = { ...environment }
const isRelease = args[0] === 'build' && !args.includes('--debug')
if (isRelease) {
  // Rust writes the folders of its libraries into the program, and with them the name of the account that builds it.
  env.CARGO_ENCODED_RUSTFLAGS = [...(env.RUSTFLAGS ?? '').split(' ').filter(Boolean), `--remap-path-prefix=${homedir()}=home`].join('\x1f')
}
const { status } = spawnSync(process.execPath, [cli, ...args], { cwd, env, stdio: 'inherit' })
const program = join(cwd, 'src-tauri/target/release/Party.exe')
if (status === 0 && isRelease && existsSync(program) && readFileSync(program).includes(homedir())) {
  console.error(`STOPPED: ${program} contains the folder ${homedir()}. Whoever gets it could read the name of this account.`)
  process.exit(1)
}
process.exit(status ?? 1)
