// Pictures of every screen, for looking at them. Usage: node e2e/look.mjs <folder>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { startStack } from '../../extension/e2e/stack.mjs'
import { clearProfile, openApp, writeSettings } from './app.mjs'

const folder = process.argv[2]
mkdirSync(folder, { recursive: true })
const stack = await startStack({ port: 8296, providerPort: 8295, database: 'quickassist_test_desktop' })
clearProfile()
// The quick panel is made when shortcuts are on. No keys are registered: these pictures must not take any from the user.
const ACTIONS = ['answer', 'explain', 'summarize', 'rewrite', 'translate', 'solve', 'debug', 'capture', 'analyse', 'open', 'hide', 'restore', 'cancel', 'clear']
writeSettings({ backendUrl: stack.origin, shortcutsOn: true, shortcuts: Object.fromEntries(ACTIONS.map((action) => [action, { keys: null, enabled: false }])) })
const app = await openApp()
const { page } = app
const session = await page.context().newCDPSession(page)
const size = (width, height) => session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
const shot = async (name) => {
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(folder, `${name}.png`) })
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
  await step('02-sign-in', () => page.getByRole('button', { name: 'Continue to sign in' }).click())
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
  // The quick panel, with what a shortcut would bring.
  await app.invoke(page, 'shortcuts_turn', { on: false })
  await app.invoke(page, 'shortcuts_reset')
  const panel = await app.windowNamed('panel')
  await panel.getByRole('tab', { name: 'Text' }).click()
  await panel.getByRole('textbox').fill('What is a deadlock? Name the four conditions. (5 marks)')
  await panel.waitForTimeout(250)
  await panel.screenshot({ path: join(folder, '20-panel-question.png') })
  await panel.getByRole('button', { name: 'Answer', exact: true }).click()
  await panel.getByRole('button', { name: 'Answered as: Five marks' }).waitFor()
  await panel.waitForTimeout(250)
  await panel.screenshot({ path: join(folder, '21-panel-answer.png') })
  await panel.getByRole('button', { name: 'Answered as: Five marks' }).click()
  await panel.waitForTimeout(250)
  await panel.screenshot({ path: join(folder, '22-panel-kinds.png') })
  await panel.keyboard.press('Escape')
  await panel.getByRole('textbox').fill('Write a function that doubles a number.')
  await panel.getByRole('button', { name: 'Answer', exact: true }).click()
  await panel.getByRole('button', { name: 'Programming language: Java' }).waitFor()
  await panel.waitForTimeout(250)
  await panel.screenshot({ path: join(folder, '23-panel-code.png') })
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
  clearProfile()
  stack.stop()
}
process.exit(0)
