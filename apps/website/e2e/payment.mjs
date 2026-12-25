// Pays with the real payment window of Razorpay in its test mode, where no money moves: the built website with the
// headers it has in production, the real backend with a database of its own, and the test keys from .env.
//   npm run test:payment        QA_SHOTS=<folder> also saves what the pages look like.
// It needs the internet, and each run leaves a few test orders in the Razorpay account of the keys.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { changePlan, startSite } from './site.mjs'

const file = readFileSync(new URL('../../../.env', import.meta.url), 'utf8')
const setting = (name) => process.env[name] ?? file.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1].trim()
const razorpay = {
  keyId: setting('RAZORPAY_KEY_ID'),
  secret: setting('RAZORPAY_KEY_SECRET'),
  url: 'https://api.razorpay.com',
}
if (!razorpay.keyId?.startsWith('rzp_test_') || !razorpay.secret)
  throw new Error('This run needs the test keys of Razorpay in .env. It never uses live keys.')

const { website, stack, context, page, problems, test, finish } = await startSite({
  name: 'payment',
  port: 5304,
  razorpay,
})
page.setDefaultTimeout(30_000)

const shots = process.env.QA_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
let taken = 0
async function look(name, on = page) {
  if (!shots) return
  await on.waitForTimeout(1200) // The window of Razorpay slides in.
  await on.screenshot({ path: join(shots, `${String((taken += 1)).padStart(2, '0')}-${name}.png`) })
}

const sheet = page.frameLocator('iframe.razorpay-checkout-frame')
const pay = (price) => page.getByRole('button', { name: `Pay ₹${price}` }).click()
const dialog = (name) => page.getByRole('dialog', { name })

/** As far as the ways to pay. Razorpay asks for a mobile number first, and may remember it. */
async function waysToPay() {
  const phone = sheet.getByPlaceholder('Mobile number')
  const banks = sheet.getByText('Netbanking', { exact: true }).first()
  await phone.or(banks).first().waitFor()
  if (await phone.isVisible()) {
    await look('mobile-number')
    await phone.fill('9000090000')
    await sheet.getByRole('button', { name: 'Continue' }).click()
  }
  await banks.waitFor()
  await look('ways-to-pay')
  return banks
}

/**
 * `answer` is the button on the page of the made-up bank: Success or Failure. The wide window lists every bank, the
 * narrow one shows a few under short names: IDBI is only in the first, SBI only in the second.
 */
async function payAtBank(answer) {
  await (await waysToPay()).click()
  // Both are waited for together, and the click gives up first: a bank that is not offered fails this one test and
  // is named in what it prints, instead of ending the whole run.
  const [bank] = await Promise.all([
    context.waitForEvent('page', { timeout: 45_000 }),
    sheet
      .getByText(/^(IDBI|SBI)$/)
      .first()
      .click(),
  ])
  await bank.waitForLoadState()
  await look('bank', bank)
  await bank.getByRole('button', { name: answer }).click()
}

/** The pixel in the top left corner, as the person sees it. */
async function corner() {
  const png = await page.screenshot({ clip: { x: 2, y: 2, width: 1, height: 1 } })
  return page.evaluate(
    async (source) => {
      const picture = Object.assign(new Image(), { src: source })
      await picture.decode()
      const canvas = new OffscreenCanvas(1, 1).getContext('2d')
      canvas.drawImage(picture, 0, 0)
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)
    },
    `data:image/png;base64,${png.toString('base64')}`,
  )
}

/** The notice about a refused payment lies over the window, with a cross of its own in the same place. */
async function closeWindow() {
  const leave = sheet.getByRole('button', { name: 'Yes, exit' })
  for (let clicks = 0; clicks < 3 && !(await leave.isVisible()); clicks += 1) {
    await sheet.getByTestId('checkout-close').click({ force: true })
    await page.waitForTimeout(1000)
  }
  await leave.click()
}

const plans = await stack.admin('GET', '/plans')
const [extension, app] = ['EXTENSION', 'DESKTOP'].map((product) =>
  plans.find((plan) => plan.product === product && plan.name === 'Pro'),
)
await changePlan(stack, extension, { is_public: true, price: 499 })
await changePlan(stack, app, { is_public: true, price: 699 })
const buyer = { name: 'Asha Rao', email: 'asha.rao@example.com', password: `Pay-${stack.password}` }
const orders = async (status) => (await stack.admin('GET', `/orders?status=${status}`)).items

await test('Razorpay accepts the keys', async () => {
  assert.deepEqual(await stack.admin('GET', '/payments/status'), { mode: 'TEST', problem: null })
})

await test('a new customer reaches the payment window, and closing it has cost nothing', async () => {
  await page.goto(`${website}/pricing`)
  await page
    .getByRole('region', { name: 'Prices of the Browser extension' })
    .getByRole('link', { name: 'Choose Pro' })
    .click()
  await page.getByLabel('Name').fill(buyer.name)
  await page.getByLabel('Email').fill(buyer.email)
  await page.getByLabel('Password', { exact: true }).fill(buyer.password)
  await page.getByRole('button', { name: 'Make my account' }).click()
  await dialog('Pro for the browser extension').waitFor()
  await look('before-paying')
  await pay(499)
  await waysToPay()
  assert.ok(Math.max(...(await corner())) < 40, 'the page around the window stays dark')
  await closeWindow()
  await dialog('You have not paid yet').waitFor()
  await look('closed')
  assert.equal((await orders('PENDING')).length, 1)
})

await test('a payment that the bank refuses starts nothing, and the page says why', async () => {
  await pay(499)
  await payAtBank('Failure')
  await sheet
    .getByText(/didn.t go through|failed/i)
    .first()
    .waitFor()
  await look('refused')
  await closeWindow()
  await dialog('The payment did not go through')
    .getByText(/declined by the bank/)
    .waitFor()
  await look('refused-and-closed')
  assert.equal((await orders('PAID')).length, 0)
})

await test('a payment that succeeds starts the plan at once', async () => {
  await pay(499)
  await payAtBank('Success')
  await dialog('Pro is running').waitFor()
  await look('paid')
  const [order] = await orders('PAID')
  assert.match(order.razorpay_payment_id, /^pay_\w+$/)
  await dialog('Pro is running').getByRole('link', { name: 'Go to your account' }).click()
  await page.getByText(order.razorpay_payment_id).waitFor()
  await look('account')
})

await test('on a phone: whoever has paid gets the plan, even if the browser cannot report it', async () => {
  await page.setViewportSize({ width: 375, height: 760 })
  await page.route('**/payment/verify', (route) => route.abort())
  await page.goto(`${website}/pricing`)
  await page
    .getByRole('region', { name: 'Prices of the Windows app' })
    .getByRole('button', { name: 'Choose Pro' })
    .click()
  await look('phone-before-paying')
  await pay(699)
  await payAtBank('Success')
  await dialog('Pro is running').waitFor()
  await look('phone-paid')
  assert.equal((await orders('PAID')).length, 2)
})

await test('no page threw an error, and Razorpay needed nothing that our headers forbid', async () => {
  assert.deepEqual(problems, [])
})

await finish()
