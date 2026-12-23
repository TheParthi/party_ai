// Pictures of every screen, for looking at them. Usage: node e2e/look.mjs <folder>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { startStack } from '../../extension/e2e/stack.mjs'
import { clearProfile, openApp, writeSettings } from './app.mjs'

const folder = process.argv[2]
mkdirSync(folder, { recursive: true })
const stack = await startStack({ port: 8296, providerPort: 8295, database: 'quickassist_test_desktop' })
clearProfile()
writeSettings({ backendUrl: stack.origin })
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
