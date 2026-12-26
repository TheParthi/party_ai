// What a customer does on the website, from the first visit to a running plan: the built website in a real Chromium,
// the real backend with a database of its own, and an administrator who answers in between.
//   npm run test:browser --workspace @quickassist/website
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startGoogle } from './google.mjs'
import { startMail } from './mail.mjs'
import { startRazorpay } from './razorpay.mjs'
import { changePlan, startSite } from './site.mjs'

// Small stand-ins for the packages of a release.
const release = mkdtempSync(join(tmpdir(), 'quickassist-release-'))
const packages = ['Party_1.2.3_x64-setup.exe', 'party-extension-chrome-1.2.3.zip', 'party-extension-edge-1.2.3.zip']
mkdirSync(join(release, '1.2.3'))
for (const name of [...packages, 'party-server-1.2.3.zip'])
  writeFileSync(join(release, '1.2.3', name), `This stands for ${name}`)
process.env.DOWNLOADS_DIR = release

const razorpay = await startRazorpay(5301)
const mail = await startMail(5302)
const people = {
  new: { sub: '100200300', email: 'new.person@gmail.com', name: 'New Person' },
  office: { sub: '100200301', email: 'taken@office.example', name: 'Office Person' },
}
const google = await startGoogle(5303, Object.values(people))
const { website, stack, page, problems, test, finish } = await startSite({
  name: 'journey',
  port: 5298,
  razorpay,
  mail,
  google,
})
await page.route('https://checkout.razorpay.com/**', (route) =>
  route.fulfill({ contentType: 'text/javascript', body: razorpay.script }),
)

const shots = process.env.QA_SHOTS ?? release
const shot = (name) => join(shots, `${name}.png`)

const plans = await stack.admin('GET', '/plans')
const planOf = (product, name) => plans.find((plan) => plan.product === product && plan.name === name)
const PAY = 'Pay by UPI to shop@examplebank and write your email address in the note.'
// At first people pay the administrator. The second customer pays on the website.
await stack.admin('PATCH', '/settings', {
  online_payment_enabled: false,
  payment_note: PAY,
  support_email: 'help@example.com',
})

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
  await changePlan(stack, pro, { is_public: true, price: 249 })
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

const buyer = { name: 'Online Buyer', email: 'buyer@example.com', password: `Buy-${stack.password}` }
/** Presses Pay and waits for the window of Razorpay. Returns the number of the order there. */
async function openWindow(price) {
  await page.evaluate(() => delete window.opened)
  await page
    .getByRole('button', { name: `Pay ₹${price}` })
    .first()
    .click()
  await page.waitForFunction(() => window.opened)
  assert.equal(await page.getByRole('dialog').count(), 0, 'our own dialog would lie in front of the window')
  return page.evaluate(() => window.opened.options.order_id)
}
const report = (values) => page.evaluate((handed) => window.opened.options.handler(handed), values)
const pricesOf = (product) => page.getByRole('region', { name: `Prices of the ${product}` })

await test('a new customer chooses a plan, signs up, pays on the website, and the plan runs at once', async () => {
  await stack.admin('PATCH', '/settings', { online_payment_enabled: true })
  await changePlan(stack, planOf('DESKTOP', 'Pro'), { is_public: true, price: 399 })
  await page.goto(`${website}/pricing`)
  await page.getByText('We never get your card number').waitFor()
  await pricesOf('Windows app').getByRole('link', { name: 'Choose Pro' }).click()
  await page.getByLabel('Name').fill(buyer.name)
  await page.getByLabel('Email').fill(buyer.email)
  await fillPassword(buyer.password)
  await page.getByRole('button', { name: 'Make my account' }).click()
  await page.getByRole('dialog', { name: 'Pro for the Windows app' }).waitFor()
  const order = await openWindow(399)
  const shown = await page.evaluate(() => window.opened.options)
  assert.deepEqual([shown.amount, shown.key, shown.prefill.email], [39900, razorpay.keyId, buyer.email])
  await report(razorpay.pay(order))
  const paid = page.getByRole('dialog', { name: 'Pro is running' })
  await paid.getByText(/You have it until/).waitFor()
  await paid.getByRole('link', { name: 'Go to your account' }).click()
  await page.getByText('Pro plan').waitFor()
  await page.getByText(/^pay_/).waitFor()
})

await test('whoever closes the window has not paid, and a made-up report starts nothing', async () => {
  await page.goto(`${website}/pricing`)
  await pricesOf('Windows app').getByRole('button', { name: 'Order Pro again' }).waitFor()
  await pricesOf('browser extension').getByRole('button', { name: 'Choose Pro' }).click()
  const order = await openWindow(249)
  await page.evaluate(() => window.opened.options.modal.ondismiss())
  await page.getByRole('dialog', { name: 'You have not paid yet' }).waitFor()
  assert.equal(await openWindow(249), order, 'the second try is about the same order')
  await report({ razorpay_order_id: order, razorpay_payment_id: 'pay_0', razorpay_signature: '0'.repeat(64) })
  await page.getByRole('dialog', { name: 'This payment could not be confirmed' }).waitFor()
  const { items } = await stack.admin('GET', '/orders?status=PENDING')
  assert.equal(items.length, 1)
})

await test('somebody who paid and lost the page finds the plan running', async () => {
  await page.goto(`${website}/account`)
  await page.getByRole('heading', { name: /Pro order waits/ }).waitFor()
  razorpay.pay(await openWindow(249)) // and the browser never hears of it
  await page.goto(`${website}/account`)
  await page.getByRole('region', { name: 'Browser extension' }).getByText('Pro plan').waitFor()
  assert.equal(await page.getByRole('button', { name: /^Pay/ }).count(), 0)
})

const OWNER = {
  business_name: 'Example Traders',
  business_address: '12 Example Street\nChennai 600001',
  support_email: 'help@example.com',
  support_phone: '+91 90000 00000',
  complaints_person: 'Asha Rao',
  refund_days: 10,
}
const missingOn = async (place, words) => {
  const text = await place.innerText()
  return words.filter((word) => !text.includes(word))
}

await test('what the administrator enters about the owner is on the pages', async () => {
  await stack.admin('PATCH', '/settings', OWNER)
  for (const [path, ...words] of [
    ['/about', 'Example Traders', 'Chennai 600001'],
    ['/contact', 'help@example.com', '+91 90000 00000', 'Asha Rao', 'Chennai 600001'],
    ['/terms', 'Example Traders', 'Chennai 600001'],
    ['/privacy', 'Example Traders', 'Scripted'], // the AI company that is turned on
    ['/refunds', 'within 10 days', 'help@example.com', 'We close your account although you broke no rule'],
  ]) {
    await page.goto(website + path)
    await page.getByRole('heading', { level: 1 }).waitFor()
    await page.getByRole('contentinfo').getByText('Party is run by Example Traders.').waitFor()
    assert.deepEqual(await missingOn(page.getByRole('main'), words), [], path)
  }
})

await test('the receipt says who was paid, by whom, how much and for what', async () => {
  await page.goto(`${website}/account`)
  await page.getByRole('link', { name: /^Receipt for Pro, Windows app/ }).click()
  await page.getByRole('heading', { level: 1, name: 'Receipt' }).waitFor()
  const words = [OWNER.business_name, 'Chennai 600001', buyer.name, buyer.email, 'Pro for the Windows app', '₹399']
  assert.deepEqual(await missingOn(page.getByRole('article'), [...words, 'pay_', 'no real money was taken']), [])
  assert.match(await page.title(), /^Receipt \d/, 'the name of the file when somebody saves it')
})

await test('a forgotten password is replaced with the link from the email, which works once', async () => {
  await page.goto(`${website}/account`)
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await page.getByRole('link', { name: 'Sign in' }).first().click()
  await page.getByLabel('Email').fill(buyer.email)
  await page.getByRole('link', { name: 'Forgotten your password?' }).click()
  const box = (title) => page.getByRole('region', { name: `Party: ${title}` })
  const send = async () => {
    await page.getByRole('button', { name: 'Send the link' }).click()
    await box('Check your email').waitFor()
  }
  await send()
  const letter = await mail.next(1)
  assert.equal(letter.to, buyer.email)
  const [link] = letter.text.match(/https?:\S+/)
  assert.ok(link.startsWith(`${website}/new-password#`))

  const choose = async (password) => {
    await page.getByLabel('New password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Save the new password' }).click()
  }
  const forgotten = buyer.password
  await page.goto(link)
  await page.getByLabel('New password', { exact: true }).waitFor()
  assert.equal(page.url(), `${website}/new-password`, 'the secret stays in the address')
  buyer.password = `New-${stack.password}`
  await choose(buyer.password)
  await box('Password changed').waitFor()
  await page.goto('about:blank')
  await page.goto(link)
  await choose(`Other-${stack.password}`)
  await box('This link no longer works').waitFor()

  await page.goto(`${website}/signin`)
  await page.getByLabel('Email').fill(buyer.email)
  await fillPassword(forgotten)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('The email or password is not correct.').waitFor()
  await fillPassword(buyer.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/account/)

  // Nobody learns here who has an account.
  await page.goto(`${website}/forgot-password`)
  await page.getByLabel('Email').fill('nobody@example.com')
  await send()
  await page.waitForTimeout(1500)
  assert.equal(mail.letters.length, 1)
})

await test('whoever deletes their account is gone, and what they paid stays without their name', async () => {
  await page.goto(`${website}/account/settings`)
  await page.getByRole('button', { name: 'Delete my account' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' })
  await dialog.getByText(/^Pro for the Windows app runs until/).waitFor()
  const confirm = async (password) => {
    await dialog.getByLabel('Your password').fill(password)
    await dialog.getByRole('button', { name: 'Delete my account' }).click()
  }
  await confirm('not the right password')
  await dialog.getByText('The password is not correct.').waitFor()
  await confirm(buyer.password)
  await page.getByRole('heading', { level: 1, name: 'Is my account gone?' }).waitFor()

  await page.goto(`${website}/signin`)
  await page.getByLabel('Email').fill(buyer.email)
  await fillPassword(buyer.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('The email or password is not correct.').waitFor()
  assert.deepEqual((await stack.admin('GET', `/users?search=${buyer.email}`)).items, [])
  const paid = (await stack.admin('GET', '/orders?status=PAID')).items.filter((order) => order.razorpay_payment_id)
  assert.deepEqual(paid.map(({ price }) => Number(price)).sort(), [249, 399])
  assert.ok(!JSON.stringify(paid).includes(buyer.name) && !JSON.stringify(paid).includes(buyer.email))
})

const account = async () => (
  await page.waitForURL(/\/account$/),
  page.getByRole('link', { name: 'Your account' }).first().waitFor()
)
const withGoogle = (where) => page.locator(where).getByRole('link', { name: 'Continue with Google' })
/** What a program does: it asks, and leaves the rest to the page. */
const program = async (path, body) => {
  const response = await fetch(`${stack.origin}/api/v1/auth/browser${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-QA-Client': 'desktop' },
    body: body && JSON.stringify(body),
  })
  return { status: response.status, ...(await response.json()) }
}

await test('with Google an account needs no password, and cancelling there is no error', async () => {
  await page.goto(`${website}/signin`)
  await withGoogle('main').click()
  await page.getByRole('link', { name: 'Cancel' }).click()
  await page.getByText('You did not finish signing in with Google.').waitFor()
  await withGoogle('main').click()
  await page.getByRole('link', { name: people.new.email }).click()
  await account()
  await page.reload()
  await account()
  await page.goto(`${website}/account/settings`)
  await page.getByRole('button', { name: 'Set password' }).waitFor()
  await page.screenshot({ path: shot('settings-without-password') })
})

await test('a program signs in through the website, with the account of the website', async () => {
  const asked = await program('')
  assert.equal(new URL(asked.url).origin, website)
  assert.ok(!asked.url.includes(asked.secret))
  await page.goto(asked.url)
  await page.getByRole('heading', { name: 'Sign in to the Windows app?' }).waitFor()
  await page.getByText(asked.code).waitFor()
  await page.screenshot({ path: shot('connect') })
  assert.equal((await program('/finish', { secret: asked.secret })).status, 409)
  await page.getByRole('button', { name: 'Yes, sign in' }).click()
  await page.waitForURL(/\/connect\/done$/)
  const session = await program('/finish', { secret: asked.secret })
  assert.equal(session.status, 200)
  assert.equal(session.user.email, people.new.email)
  assert.equal((await program('/finish', { secret: asked.secret })).status, 410)
})

await test('somebody who is signed out comes back from Google to the question of the program', async () => {
  await page.context().clearCookies()
  const asked = await program('')
  await page.goto(asked.url)
  await page.getByRole('link', { name: people.new.email }).click()
  await page.getByRole('button', { name: 'No', exact: true }).click()
  await page.getByRole('heading', { name: 'Nobody was signed in' }).waitFor()
  assert.equal((await program('/finish', { secret: asked.secret })).status, 410)
})

await test('an account with a password is not given to an address that Google only knows', async () => {
  await stack.admin('POST', '/users', {
    email: people.office.email,
    full_name: 'First Person',
    password: person.password,
    role: 'USER',
  })
  await page.context().clearCookies()
  await page.goto(`${website}/signup`)
  await withGoogle('main').click()
  await page.getByRole('link', { name: people.office.email }).click()
  await page.getByText('There is already an account with this email address.').waitFor()
  await page.screenshot({ path: shot('signin-problem') })
})

await test('a website that was not built for a public address asks search engines to stay away', async () => {
  assert.match(await (await fetch(`${website}/robots.txt`)).text(), /^Disallow: \/$/m)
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
  for (const path of [
    ...['/', '/pricing', '/download', '/help', '/about', '/contact', '/terms', '/privacy', '/refunds'],
    ...['/signup', '/signin', '/forgot-password', '/new-password', '/connect/done', '/nowhere'],
  ]) {
    await page.goto(website + path)
    await page.getByRole('heading', { level: 1 }).waitFor()
    if (path === '/signin') await page.screenshot({ path: shot('signin-phone') })
    assert.ok(
      (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
      `${path} is too wide`,
    )
  }
})

await test('no page threw an error', () => assert.deepEqual(problems, []))

await finish()
razorpay.close()
mail.close()
google.close()
rmSync(release, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
