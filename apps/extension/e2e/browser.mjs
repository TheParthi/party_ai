// Chrome with the built extension, and the actions of a person using it.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { mustBeOffScreen } from '../../../infrastructure/scripts/off-screen.mjs'
import { attach, until } from './targets.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Builds for the test backend. `onAllSites` is the state after a user allowed the button on every site. */
export function buildExtension(backend, folder = 'dist-e2e') {
  const env = { ...process.env, VITE_BACKEND_URL: backend, QA_OUT_DIR: folder }
  const built = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: root, env, encoding: 'utf8' })
  if (built.status !== 0) throw new Error(built.stderr)
  const plain = join(root, folder)
  const onAllSites = join(root, `${folder}-sites`)
  rmSync(onAllSites, { recursive: true, force: true })
  cpSync(plain, onAllSites, { recursive: true })
  const file = join(onAllSites, 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  // A test cannot press Chrome's own permission dialog, so this copy starts with what it would grant.
  writeFileSync(file, JSON.stringify({ ...manifest, permissions: [...manifest.permissions, ...manifest.optional_permissions], optional_permissions: [], optional_host_permissions: [], host_permissions: ['<all_urls>'] }))
  return { plain, onAllSites }
}

export const newProfile = () => mkdtempSync(join(tmpdir(), 'quickassist-e2e-'))
export const removeProfile = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })

/** QA_BROWSER=chrome or edge uses the installed browser in place of Playwright's Chromium. */
const branded = { chrome: 'chrome', edge: 'msedge' }[process.env.QA_BROWSER]

/** `scale` is the display scaling of the computer, such as 1.5 for 150%. */
export async function openBrowser(extension, profile, { scale, args = [], ignoreDefaultArgs = [], ...options } = {}) {
  mustBeOffScreen()
  const context = await chromium.launchPersistentContext(profile, {
    channel: branded ?? 'chromium',
    headless: process.env.QA_HEADED !== '1',
    viewport: scale ? null : { width: 1000, height: 700 },
    ...options,
    ignoreDefaultArgs: [...ignoreDefaultArgs, ...(branded ? ['--disable-extensions'] : [])],
    args: [...args, ...(branded ? [] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), '--enable-unsafe-extension-debugging', ...(scale ? [`--force-device-scale-factor=${scale}`, '--window-size=1300,900'] : [])],
  })
  const cdp = await context.browser().newBrowserCDPSession()
  // Asked for before loading, because the worker can be there before the answer to the command.
  const started = context.waitForEvent('serviceworker').catch((error) => error)
  // The browsers that people install ignore --load-extension.
  if (branded) await cdp.send('Extensions.loadUnpacked', { path: extension })
  const worker = context.serviceWorkers()[0] ?? (await started)
  if (worker instanceof Error) throw worker
  const id = new URL(worker.url()).host
  const page = context.pages()[0] ?? (await context.newPage())
  const workerLog = []
  worker.on('console', (message) => ['error', 'warning'].includes(message.type()) && workerLog.push(message.text()))

  /** Presses the toolbar icon while `page` is in front, which also grants `activeTab` as it does for a person. */
  async function openPopup(from = page) {
    await from.bringToFront()
    const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })
    const tab = targetInfos.find(({ url }) => url === from.url())
    await cdp.send('Extensions.triggerAction', { id, targetId: tab.targetId })
    return attach(cdp, `${id}/popup.html`)
  }
  return {
    context,
    worker,
    id,
    page,
    workerLog,
    openPopup,
    panel: () => attach(cdp, `${id}/panel.html`),
    async openPanel() {
      const popup = await openPopup()
      await popup.click('Open the assistant*')
      return attach(cdp, `${id}/panel.html`)
    },
    /** What Chrome calls after a click in its right-click menu, which a test cannot press. */
    chooseMenu: (menuItemId, selectionText) =>
      worker.evaluate(
        async ([menuItemId, selectionText]) => {
          const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
          chrome.contextMenus.onClicked.dispatch({ menuItemId, selectionText }, tab)
        },
        [menuItemId, selectionText],
      ),
    /** What Chrome calls after a shortcut, which a test cannot press either. */
    useShortcut: (command) =>
      worker.evaluate(async (command) => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
        chrome.commands.onCommand.dispatch(command, tab)
      }, command),
    storage: () => worker.evaluate(async () => ({ local: await chrome.storage.local.get(), session: await chrome.storage.session.get() })),
    close: () => context.close(),
  }
}

export async function signIn(panel, { email, password }, then = 'New conversation') {
  await panel.seen('Sign in to QuickAssist')
  await panel.fill('Email', email)
  await panel.fill('Password', password)
  await panel.click('Sign in')
  await panel.seen(then)
}

export async function ask(panel, text, label = 'Your question') {
  await panel.fill(label, text)
  await panel.click('Send')
}
/** The answer is complete when it can be written again. */
export const answered = (panel, timeout = 20_000) => until(() => panel.canPress('Write the answer again'), 'the answer to finish', timeout).catch(async (error) => {
  throw new Error(`${error.message}\n${await panel.text()}`)
})
