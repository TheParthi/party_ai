// What Windows itself says about windows. A page under test always believes that it is visible.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('win32.ps1', import.meta.url))
const helper = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: ['pipe', 'pipe', 'inherit'] })
helper.unref()
process.on('exit', () => helper.kill())
const waiting = []
createInterface({ input: helper.stdout }).on('line', (line) => waiting.shift()(JSON.parse(line).answer))

export const win32 = (name, options = {}) =>
  new Promise((resolve) => {
    waiting.push(resolve)
    helper.stdin.write(`${JSON.stringify({ name, ...options })}\n`)
  })
export const windowsOf = async (process) => [(await win32('windows', { process })) ?? []].flat()
/** The main window, without the layers and helper windows of the same process. */
export const mainWindow = async ({ child }) => (await windowsOf(child.pid)).find(({ title }) => title === 'QuickAssist AI')
/** The bar. */
export const quickPanel = async ({ child }) => (await windowsOf(child.pid)).find(({ title }) => title.endsWith('Quick panel'))
export const barShown = async (app) => (await quickPanel(app))?.visible === true
export const isShown = async (app) => (await mainWindow(app))?.visible === true
