// Starts the real application with a profile of its own, and connects to its windows as a browser test would.
// Nothing of the user's own Party is touched: a profile has its own settings, session, windows and start entry.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { mustBeOffScreen } from '../../../infrastructure/scripts/off-screen.mjs'

/** QA_SLOT=1 (to 9) uses another profile, other ports, another database and another hidden desktop, so that runs can go on side by side. */
const slot = Number(process.env.QA_SLOT ?? 0)
export const ports = { gate: 8294 + 10 * slot, provider: 8295 + 10 * slot, backend: 8296 + 10 * slot }
export const database = `quickassist_test_desktop${slot ? `_${slot}` : ''}`
export const PROFILE = `browser-test${slot ? `-${slot}` : ''}`
const PORT = 9333 + slot
const target = fileURLToPath(new URL('../src-tauri/target/', import.meta.url))
export const program = process.env.QA_PROGRAM || [join(target, 'debug/Party.exe'), join(target, 'release/Party.exe')].find(existsSync)
/** Only a debug build takes a recording in place of the microphone, and a file in place of the browser. Any other would listen to whoever works at this computer. */
export const takesRecording = /[\\/]target[\\/]debug[\\/]/.test(program ?? '')
const identifier = `ai.quickassist.desktop.${PROFILE}`
const folders = [join(process.env.APPDATA, identifier), join(process.env.LOCALAPPDATA, identifier)]
const settingsFile = join(folders[0], 'settings.json')

/** Holds the title of the window that tests mean by "the program in front". A hidden desktop has none. */
export const sourceFile = join(folders[0], 'source.txt')
/** Gets the address of a page to sign in on, which would open on the screen of whoever works at this computer. */
export const browserFile = join(folders[0], 'browser.txt')

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
export async function until(check, what, timeout = 10_000) {
  const end = Date.now() + timeout
  for (let problem; ; ) {
    try {
      const found = await check()
      if (found) return found
    } catch (error) {
      problem = error
    }
    if (Date.now() > end) throw new Error(`Timed out: ${what}${problem ? ` (${problem.message})` : ''}`)
    await pause(50)
  }
}

/** WebView2 can hold its files for some seconds after the program has ended, and Node does not wait for every kind of refusal. */
export async function clearProfile() {
  for (const folder of folders) await until(() => (rmSync(folder, { recursive: true, force: true }), true), `${folder} to be deleted`, 30_000)
}
export const readSettings = () => JSON.parse(readFileSync(settingsFile, 'utf8'))
export function writeSettings(settings) {
  mkdirSync(folders[0], { recursive: true })
  writeFileSync(settingsFile, JSON.stringify(settings))
}

/**
 * `page` is the main window. Its console errors are collected in `log`. After the first start only the bar opens by itself,
 * and a hidden page draws nothing, so the main window is opened too unless `alone` is set.
 */
export async function openApp({ args = [], sound = '', alone = false } = {}) {
  mustBeOffScreen()
  if (sound && !takesRecording) throw new Error('This program would use the real microphone. Listening is tested with the debug build only.')
  const env = { ...process.env, QUICKASSIST_PROFILE: PROFILE, QUICKASSIST_TEST_SOURCE: sourceFile, QUICKASSIST_TEST_BROWSER: browserFile, QUICKASSIST_TEST_SOUND: sound, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }
  const child = spawn(program, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += data))
  const gone = new Promise((resolve) => child.on('exit', resolve))
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), 'the application to start', 20_000).catch((error) => {
    child.kill()
    throw new Error(`${error.message}\n${output}`)
  })
  const [context] = browser.contexts()
  const log = []
  const watch = (page) => {
    page.on('console', (message) => ['error', 'warning'].includes(message.type()) && log.push(message.text()))
    page.on('pageerror', (error) => log.push(String(error.stack ?? error)))
  }
  context.pages().forEach(watch)
  context.on('page', watch)
  const invoke = (page, command, input) => page.evaluate(([name, args]) => window.__TAURI_INTERNALS__.invoke(name, args), [command, input])
  const labelOf = (page) => page.evaluate(() => window.__TAURI_INTERNALS__?.metadata.currentWindow.label)
  const windowNamed = (label, timeout) =>
    until(async () => {
      for (const page of context.pages()) if ((await labelOf(page).catch(() => null)) === label) return page
    }, `the window "${label}"`, timeout)
  const page = await windowNamed('main', 20_000)
  const bar = await windowNamed('panel', 20_000)
  if (!alone) await invoke(bar, 'panel_expand', { conversation: null })
  return {
    child,
    context,
    page,
    bar,
    log,
    gone,
    invoke,
    windowNamed,
    output: () => output,
    close: async () => {
      await browser.close().catch(() => undefined)
      child.kill()
      await gone
      // WebView2's own processes let go of the profile a moment later.
      await pause(300)
    },
  }
}
