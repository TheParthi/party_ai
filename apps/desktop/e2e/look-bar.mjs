// Pictures of the bar in all its states, see-through where it is. Usage: node e2e/look-bar.mjs <folder>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unreadable } from '../../../infrastructure/scripts/readable.mjs'
import { startStack } from '../../extension/e2e/stack.mjs'
import { clearProfile, database, openApp, pause, ports, takesRecording, until, writeSettings } from './app.mjs'
import { quickPanel } from './win32.mjs'

const folder = process.argv[2]
mkdirSync(folder, { recursive: true })
const stack = await startStack({ port: ports.backend, providerPort: ports.provider, database })
await clearProfile()
// Keys that no keyboard has are registered: these pictures must not take any from the user.
const FAR = { answer: 13, explain: 14, summarize: 15, rewrite: 16, translate: 17, capture: 18, open: 19, hide: 20, listen: 21, send: 22, cancel: 23, result: 24 }
writeSettings({ backendUrl: stack.origin, welcomed: true, shortcutsOn: true, shortcuts: Object.fromEntries([...['clear', 'move_left', 'move_right', 'move_up', 'move_down', 'scroll_up', 'scroll_down', 'previous', 'next'].map((action) => [action, { keys: null, enabled: false }]), ...Object.entries(FAR).map(([action, key]) => [action, { keys: `Ctrl+Alt+Shift+F${key}`, enabled: true }])]) })
const app = await openApp({ sound: process.argv[3] ?? '' })
const bar = await app.windowNamed('panel')
bar.setDefaultTimeout(5_000)
// The pictures show the keys that people really have.
const rows = await app.invoke(bar, 'shortcuts_get')
const shown = { ...rows, actions: rows.actions.map((row) => ({ ...row, keys: row.default, enabled: true, warning: null, problem: null })) }
const showKeys = () => bar.evaluate((payload) => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'shortcuts-changed', payload }), shown)
const step = async (name, action) => {
  try {
    await action()
  } catch (error) {
    console.log(`${name}: ${error.message.split('\n').slice(0, 5).join('\n')}`)
  }
  await showKeys()
  await pause(350)
  await bar.screenshot({ path: join(folder, `${name}.png`), omitBackground: true })
  for (const text of await bar.evaluate(unreadable)) console.log(`${name}: too pale: ${text}`)
  const { width, height, visible } = (await quickPanel(app)) ?? {}
  const box = await bar.locator('.fit').boundingBox()
  console.log(name, `window ${width}x${height}${visible ? '' : ' HIDDEN'}, drawn ${box?.width}x${box?.height}`)
}
const plans = await stack.admin('GET', '/plans')
const [free, pro] = ['Free', 'Pro'].map((name) => plans.find((plan) => plan.product === 'DESKTOP' && plan.name === name))
const allow = ({ id, name, description }, more) => stack.admin('PUT', `/plans/${id}`, { name, description, is_public: true, ...more })
await allow(pro, { price: 499, period_days: 30, text_limit: 500, image_limit: 100, audio_minutes: 300 })
const button = (name) => bar.getByRole('button', { name })
const menu = () => bar.getByTitle('Open the menu').click()
const tab = (name) => bar.getByRole('tab', { name, exact: true }).click()
const picture = fileURLToPath(new URL('../../extension/public/icons/128.png', import.meta.url))
const theme = async (name, action) => {
  await menu()
  await tab('Settings')
  await bar.getByText(name, { exact: true }).click()
  await action?.()
}
try {
  await step('01-sign-in', () => bar.getByText('Sign in to continue').waitFor())
  if (takesRecording) {
    await step('01-in-browser', async () => {
      await button('Continue with Google').click()
      await bar.getByText('The page there shows the same code').waitFor()
    })
    await button('Cancel').click()
  }
  await step('02-log-in', () => button('Log in').click())
  await step('03-pill', async () => {
    await bar.getByLabel('Email').fill(stack.user.email)
    await bar.getByLabel('Password', { exact: true }).fill(stack.user.password)
    await button('Log in').click()
    await bar.getByText('Waiting for input').waitFor()
  })
  for (const mode of (process.env.QA_MODES ?? 'dark,light').split(',')) {
    await step(`${mode}-settings`, () => theme(mode === 'dark' ? 'Dark' : 'Light'))
    await step(`${mode}-home`, () => tab('Home'))
    await step(`${mode}-plans`, () => tab('Plans'))
    await step(`${mode}-profile`, () => tab('Profile'))
    await step(`${mode}-select`, async () => {
      await tab('Settings')
      await bar.getByRole('combobox', { name: 'Type' }).click()
    })
    await step(`${mode}-more`, async () => {
      await bar.keyboard.press('Escape')
      await button(/^More settings/).click()
    })
    await step(`${mode}-about`, async () => {
      await bar.keyboard.press('Escape')
      await button(/^Your resume/).click()
    })
    await step(`${mode}-shortcuts`, async () => {
      await bar.keyboard.press('Escape')
      await button(/^Edit shortcuts/).click()
    })
    await step(`${mode}-pill`, async () => {
      await bar.keyboard.press('Escape')
      await bar.keyboard.press('Escape')
    })
    await step(`${mode}-ask`, async () => {
      await menu()
      await button(/^Send to AI/).click()
      if (await button('New conversation').isEnabled()) await button('New conversation').click()
      await tab('Ask')
    })
    await step(`${mode}-answer`, async () => {
      await bar.getByRole('textbox').fill('What is a closure?')
      await bar.keyboard.press('Enter')
      await button('Write the answer again').waitFor()
    })
    await step(`${mode}-code`, async () => {
      if (await button('More ways to ask').count()) await button('More ways to ask').click()
      await tab('Code')
      await bar.getByRole('textbox').first().fill('Explain closures with an example.')
      await bar.keyboard.press('Enter')
      await bar.locator('.answer pre').first().waitFor()
      await button('Write the answer again').waitFor()
    })
    await step(`${mode}-picture`, async () => {
      await button('More ways to ask').click()
      await tab('Image')
      // The field of the mode before has a button for files too.
      await bar.getByPlaceholder('Add a picture, then ask about it').waitFor()
      await bar.locator('input[type=file]').setInputFiles(picture)
      await bar.getByRole('button', { name: /^Remove/ }).waitFor()
      await button('Close').click()
    })
    await step(`${mode}-listen-ask`, async () => {
      await menu()
      await button(/^Conversation mode/).click()
    })
    await step(`${mode}-used-up`, async () => {
      await allow(free, { period_days: free.period_days, text_limit: 1, image_limit: free.image_limit, audio_minutes: free.audio_minutes })
      await menu()
      await button(/^Send to AI/).click()
      if (await button('New conversation').isEnabled()) await button('New conversation').click()
      await tab('Text')
      await bar.getByRole('textbox').fill('What is a closure?')
      await bar.keyboard.press('Enter')
      await bar.getByRole('link', { name: 'Order Pro' }).waitFor()
    })
    await allow(free, { period_days: free.period_days, text_limit: 100, image_limit: free.image_limit, audio_minutes: free.audio_minutes })
    if (process.argv[3]) {
      await step(`${mode}-listening`, async () => {
        await button(/^They know/).click()
        await button('Suggest another answer').waitFor({ timeout: 40_000 })
      })
      await step(`${mode}-tucked`, async () => {
        await app.invoke(bar, 'panel_hide')
        await pause(200)
      })
      await app.invoke(bar, 'panel_hide')
      await button('Stop listening').click()
      await button('Clear the meeting').click()
    }
    await until(() => bar.keyboard.press('Escape').then(() => bar.locator('.card').count().then((count) => count === 0)), 'the cards to close')
  }
} finally {
  console.log('console:', app.log.join('\n') || 'nothing')
  await app.invoke(bar, 'session_forget').catch(() => undefined)
  await app.close()
  await clearProfile()
  stack.stop()
}
process.exit(0)
