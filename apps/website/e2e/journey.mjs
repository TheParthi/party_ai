// What a customer does on the website, from the first visit to a running plan: the built website in a real Chromium,
// the real backend with a database of its own, and an administrator who answers in between.
//   npm run test:browser --workspace @quickassist/website
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { mustBeOffScreen } from '../../../infrastructure/scripts/off-screen.mjs'
import { startStack } from '../../extension/e2e/stack.mjs'

mustBeOffScreen()
const root = fileURLToPath(new URL('..', import.meta.url))
const vite = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url))
const [port, backendPort] = [5298, 8294]
const website = `http://localhost:${port}`

// Small stand-ins for the packages of a release.
const release = mkdtempSync(join(tmpdir(), 'quickassist-release-'))
const packages = ['Party_1.2.3_x64-setup.exe', 'party-extension-chrome-1.2.3.zip', 'party-extension-edge-1.2.3.zip']
mkdirSync(join(release, '1.2.3'))
for (const name of [...packages, 'party-server-1.2.3.zip'])
  writeFileSync(join(release, '1.2.3', name), `This stands for ${name}`)
process.env.DOWNLOADS_DIR = release

const env = {
  ...process.env,
  QA_OUT_DIR: 'dist-e2e',
  QA_WEBSITE_PORT: String(port),
  QA_BACKEND_URL: `http://127.0.0.1:${backendPort}`,
}
const built = spawnSync(process.execPath, [vite, 'build', '--logLevel', 'error'], { cwd: root, env, encoding: 'utf8' })
if (built.status !== 0) throw new Error(built.stderr)
const server = spawn(process.execPath, [vite, 'preview', '--logLevel', 'error'], { cwd: root, env, stdio: 'ignore' })
process.on('exit', () => server.kill())
const stack = await startStack({ port: backendPort, providerPort: 8295, database: 'quickassist_test_website', website })

const plans = await stack.admin('GET', '/plans')
const planOf = (product, name) => plans.find((plan) => plan.product === product && plan.name === name)
const change = (
  {
    id,
    name,
    description,
    is_public,
    price,
    period_days,
    text_limit,
    image_limit,
    audio_minutes,
    position,
    is_recommended,
  },
  changes,
) =>
  stack.admin('PUT', `/plans/${id}`, {
    name,
    description,
    is_public,
    price,
    period_days,
    text_limit,
    image_limit,
    audio_minutes,
    position,
    is_recommended,
    ...changes,
  })
const PAY = 'Pay by UPI to shop@examplebank and write your email address in the note.'
await stack.admin('PATCH', '/settings', { payment_note: PAY, support_email: 'help@example.com' })

const browser = await chromium.launch({ channel: 'chromium' })
const context = await browser.newContext({
  viewport: { width: 1280, height: 850 },
  locale: 'en-IN',
  timezoneId: 'Asia/Kolkata',
})
const page = await context.newPage()
page.setDefaultTimeout(10_000)
const problems = []
page.on('pageerror', (error) => problems.push(String(error)))

let [passed, failed] = [0, 0]
async function test(name, action) {
  const began = Date.now()
  try {
    await action()
    passed += 1
    console.log(`  ok    ${name} (${Date.now() - began} ms)`)
  } catch (error) {
    failed += 1
    console.log(`  FAIL  ${name}\n${error.stack.replace(/^/gm, '        ')}`)
  }
}

const person = { name: 'Flow Tester', email: 'flow@example.com', password: `Flow-${stack.password}` }
const fillPassword = (value) => page.getByLabel('Password', { exact: true }).fill(value)
const pro = planOf('EXTENSION', 'Pro')
let userId

await test('a plan that is not published is not offered', async () => {
  await page.goto(`${website}/pricing`)
  await page.getByText('Start free').first().waitFor()
  assert.equal(await page.getByRole('link', { name: 'Choose Pro' }).count(), 0)
})

await test('the price that the administrator publishes is the one that visitors see', async () => {
  await change(pro, { is_public: true, price: 249 })
  await page.reload()
  await page.getByText('₹249').waitFor()
})

await test('nothing can be downloaded without signing in, and the server package never', async () => {
  for (const platform of ['WINDOWS', 'CHROME', 'EDGE'])
    assert.equal((await fetch(`${stack.origin}/api/v1/downloads/${platform}`)).status, 401)
  const site = JSON.stringify(await (await fetch(`${stack.origin}/api/v1/public/site`)).json())
  assert.ok(site.includes(packages[0]) && !site.includes('party-server'))
  await page.goto(`${website}/download`)
  await page.getByRole('link', { name: 'Sign up to download' }).first().waitFor()
  await page.goto(`${website}/account`)
  await page.waitForURL(/\/signin/)
})

await test('choosing a plan leads through signing up, and back to the plan', async () => {
  await page.goto(`${website}/pricing`)
  await page.getByRole('link', { name: 'Choose Pro' }).click()
  await page.waitForURL(/\/signup/)
  await page.getByRole('button', { name: 'Make my account' }).click()
  await page.getByText('Enter your name.').waitFor()
  await page.getByLabel('Name').fill(person.name)
  await page.getByLabel('Email').fill(person.email)
  await fillPassword(person.password)
  await page.getByRole('button', { name: 'Make my account' }).click()
  await page.getByRole('dialog', { name: 'Order Pro for the browser extension?' }).waitFor()
})

await test('the order says how to pay, and waits', async () => {
  await page.getByRole('button', { name: 'Place the order' }).click()
  const placed = page.getByRole('dialog', { name: 'Your order is placed' })
  await placed.getByText(PAY).waitFor()
  await placed.getByRole('link', { name: 'Go to your account' }).click()
  await page.getByRole('heading', { name: /Pro order waits/ }).waitFor()
  await page.getByText('Free plan').first().waitFor()
})

await test('when the payment is confirmed the plan runs', async () => {
  const { items } = await stack.admin('GET', '/orders?status=PENDING')
  assert.equal(items.length, 1)
  await stack.admin('POST', `/orders/${items[0].id}/confirm`, { reference: 'UPI 123' })
  await page.reload()
  await page.getByText('Pro plan').waitFor()
  await page.getByText('Paid', { exact: true }).waitFor()
})

await test('what the administrator gives as an extra is there at once', async () => {
  const { items } = await stack.admin('GET', `/users?search=${person.email}`)
  userId = items[0].id
  await stack.admin('POST', `/users/${userId}/grants`, { product: 'DESKTOP', text_extra: 30 })
  await page.reload()
  await page.getByText('50', { exact: true }).waitFor()
  await stack.admin('POST', `/users/${userId}/grants`, { product: 'DESKTOP', is_unlimited: true })
  await page.reload()
  await page.getByText('Without limits').waitFor()
})

await test('the downloads are the packages, and the checksums are theirs', async () => {
  await page.goto(`${website}/download`)
  for (const [name, file] of [
    [/Download for Windows/, packages[0]],
    [/Download for Chrome/, packages[1]],
  ]) {
    const button = page.getByRole('button', { name }).or(page.getByRole('link', { name })).first()
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
    assert.equal(download.suggestedFilename(), file)
    const content = readFileSync(await download.path())
    assert.equal(content.toString(), `This stands for ${file}`)
    await page.getByText(createHash('sha256').update(content).digest('hex')).waitFor()
  }
})

await test('signing out closes the account, and only the right password opens it', async () => {
  await page.goto(`${website}/account`)
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await page.getByRole('link', { name: 'Sign in' }).first().waitFor()
  await page.goto(`${website}/signin`)
  await page.getByLabel('Email').fill(person.email)
  await fillPassword('not the right password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('The email or password is not correct.').waitFor()
  await fillPassword(person.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/account/)
})

await test('an account that the administrator closes is signed out', async () => {
  await stack.admin('POST', `/users/${userId}/deactivate`)
  await page.goto(`${website}/account`)
  await page.waitForURL(/\/signin/)
})

await test('every stop of the keyboard is visible, and no page is too wide for a phone', async () => {
  await page.goto(website)
  await page.getByRole('heading', { level: 1 }).waitFor()
  const hidden = []
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab')
    const stop = await page.evaluate(() => {
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(document.activeElement)
      return {
        what: document.activeElement.textContent.slice(0, 40),
        seen:
          document.activeElement === document.body ||
          (outlineStyle !== 'none' && parseFloat(outlineWidth) > 0) ||
          boxShadow !== 'none',
      }
    })
    if (!stop.seen) hidden.push(stop.what)
  }
  assert.deepEqual(hidden, [])
  await page.setViewportSize({ width: 375, height: 800 })
  for (const path of ['/', '/pricing', '/download', '/help', '/signup', '/signin']) {
    await page.goto(website + path)
    await page.getByRole('heading', { level: 1 }).waitFor()
    assert.ok(
      (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
      `${path} is too wide`,
    )
  }
})

await test('no page threw an error', () => assert.deepEqual(problems, []))

await browser.close()
stack.stop()
server.kill()
rmSync(release, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
rmSync(join(root, 'dist-e2e'), { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
