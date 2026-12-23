// Runs a Node script on a hidden desktop. Usage: node hidden.mjs e2e/run.mjs [arguments]
// QA_ON_SCREEN=1 runs it on the visible screen instead, for watching a test.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = [process.execPath, ...process.argv.slice(2)]
const hidden = process.platform === 'win32' && !process.env.QA_ON_SCREEN
const launcher = ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('hidden.ps1', import.meta.url))]
const [command, ...args] = hidden ? [...launcher, ...script] : script
const { status } = spawnSync(command, args, { stdio: 'inherit', windowsHide: true, env: { ...process.env, ...(hidden && { QA_HIDDEN_DESKTOP: '1' }) } })
process.exit(status ?? 1)
