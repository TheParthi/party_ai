// Pictures of every screen, for looking at them. Usage: node e2e/look.mjs <folder>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { unreadable } from '../../../infrastructure/scripts/readable.mjs'
import { startStack } from '../../extension/e2e/stack.mjs'
import { clearProfile, openApp, writeSettings } from './app.mjs'

const folder = process.argv[2]
mkdirSync(folder, { recursive: true })
const stack = await startStack({ port: 8296, providerPort: 8295, database: 'quickassist_test_desktop' })
await clearProfile()
// The bar has pictures of its own, look-bar.mjs. No keys are registered: these pictures must not take any from the user.
const ACTIONS = ['answer', 'explain', 'summarize', 'rewrite', 'translate', 'solve', 'debug', 'capture', 'analyse', 'open', 'hide', 'restore', 'cancel', 'clear', 'listen', 'pause', 'send']
writeSettings({ backendUrl: stack.origin, shortcutsOn: false, shortcuts: Object.fromEntries(ACTIONS.map((action) => [action, { keys: null, enabled: false }])) })
const app = await openApp()
const { page } = app
const session = await page.context().newCDPSession(page)
const size = (width, height) => session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
const shot = async (name) => {
  // React keeps the empty sheet of a page that is loaded for the first time for 300 ms.
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(folder, `${name}.png`) })
  for (const text of await page.evaluate(unreadable)) console.log(`${name}: too pale: ${text}`)
}
const step = async (name, action) => {
  try {
    await action()
  } catch (error) {
    console.log(`${name}: ${error.message.split('\n').slice(0, 6).join('\n')}`)
  }
  await shot(name)
}
try {
  await size(1100, 760)
  await step('01-welcome', () => page.getByText('This server answers.').waitFor())
  await step('02-sign-in', async () => {
    await page.getByRole('switch', { name: /Shortcuts in every program/ }).click()
    await page.getByRole('button', { name: 'Continue to sign in' }).click()
    await app.invoke(app.bar, 'panel_expand', { conversation: null })
  })
  await step('03-assistant', async () => {
    await page.getByLabel('Email').fill(stack.user.email)
    await page.getByLabel('Password', { exact: true }).fill(stack.user.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('navigation', { name: 'Places' }).waitFor()
  })
  await step('04-answer', async () => {
    await page.getByLabel('Your question').fill('What is a closure?')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Write the answer again' }).waitFor()
  })
  for (const place of ['Conversations', 'Shortcuts', 'Speech', 'Models', 'Usage', 'Settings']) {
    await step(`05-${place.toLowerCase()}`, () => page.getByRole('navigation').getByRole('button', { name: place }).click())
  }
  await step('06-usage-dark', async () => {
    await page.getByRole('radio', { name: 'Dark' }).click()
    await page.getByRole('navigation').getByRole('button', { name: 'Usage' }).click()
  })
  await step('07-answer-dark', () => page.getByRole('navigation').getByRole('button', { name: 'Assistant' }).click())
  await size(1100, 1500)
  await step('24-shortcuts', () => page.getByRole('navigation').getByRole('button', { name: 'Shortcuts' }).click())
  await step('25-recording', () => page.getByRole('button', { name: /for: Write a program/ }).click())
  await step('26-settings', () => page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click())
  await page.getByRole('navigation').getByRole('button', { name: 'Assistant' }).click()
  await size(380, 640)
  await step('08-narrow', async () => undefined)
  await step('09-narrow-menu', () => page.getByRole('button', { name: 'Menu' }).click())
  await step('10-narrow-usage', () => page.getByRole('menuitem', { name: 'Usage' }).click())
} finally {
  console.log('console:', app.log.join('\n') || 'nothing')
  await app.close()
  await clearProfile()
  stack.stop()
}
process.exit(0)
