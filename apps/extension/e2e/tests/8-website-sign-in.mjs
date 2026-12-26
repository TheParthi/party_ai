// Signing in through the website, where Google is offered. The person's part on the website is done here with the calls that its
// page makes; the website itself has tests of its own.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { until } from '../targets.mjs'

export default async function ({ test, stack, browser }) {
  const { context, page } = browser
  const website = { 'Content-Type': 'application/json', 'X-QA-Client': 'website' }
  const call = async (method, path, headers, body) => {
    const response = await fetch(`${stack.origin}/api/v1${path}`, { method, headers, body: body && JSON.stringify(body) })
    const text = await response.text()
    assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`)
    return text ? JSON.parse(text) : null
  }
  const { access_token } = await call('POST', '/auth/login', website, { email: stack.user.email, password: stack.user.password })
  const person = { ...website, Authorization: `Bearer ${access_token}` }
  const waiting = async () => (await browser.storage()).session.signIn
  let panel = await browser.openPanel()

  /** Presses the button in the panel, and gives the page that opens with the id in its address. */
  async function begin() {
    await until(() => panel.canPress('Continue with Google'), 'the button')
    const opened = context.waitForEvent('page')
    await panel.click('Continue with Google')
    const connect = await opened
    await until(() => connect.url().startsWith(`${stack.website}/connect/`), 'the website')
    return { connect, id: connect.url().split('/').at(-1) }
  }
  const signOut = async () => {
    await panel.click('Menu')
    await panel.click('Sign out')
  }

  await test('the panel opens the website, and both show the same code', async () => {
    await panel.seen('Sign in to Party')
    await until(() => panel.canPress('Continue with Google'), 'the button')
    if (process.env.QA_SHOTS) writeFileSync(`${process.env.QA_SHOTS}/panel-google.png`, await panel.screenshot())
    const { connect, id } = await begin()
    const asked = await call('GET', `/auth/browser/${id}`, website)
    assert.equal(asked.client, 'extension')
    await until(async () => (await panel.text()).includes(asked.code), 'the code')
    if (process.env.QA_SHOTS) {
      // Chrome draws the panel only while its tab is in front.
      await page.bringToFront()
      writeFileSync(`${process.env.QA_SHOTS}/panel-waiting.png`, await panel.screenshot())
      await connect.bringToFront()
    }
    const { secret } = await waiting()
    assert.ok(!connect.url().includes(secret))
    assert.ok(!(await panel.evaluate(() => document.documentElement.outerHTML)).includes(secret))

    await call('POST', `/auth/browser/${id}/agree`, person)
    // The panel asks by itself, also while it is out of sight.
    await until(async () => (await panel.text()).includes('New conversation'), 'the assistant', 15_000)
    assert.equal(await waiting(), undefined)
    await connect.close()
  })

  await test('cancelling forgets it, and refusing on the website is said', async () => {
    await signOut()
    const first = await begin()
    await first.connect.close()
    await panel.click('Cancel')
    await until(async () => (await waiting()) === undefined, 'nothing to wait')
    const second = await begin()
    await call('DELETE', `/auth/browser/${second.id}`, person)
    await until(async () => /This sign-in is over/.test(await panel.text()), 'the reason', 15_000)
    await second.connect.close()
  })

  await test('it finishes without the panel when the website is done', async () => {
    const { connect, id } = await begin()
    await panel.evaluate(() => window.close())
    await panel.closed()
    await call('POST', `/auth/browser/${id}/agree`, person)
    assert.equal((await browser.storage()).session.auth, undefined)
    // As the website does it: another address without loading a page.
    await connect.evaluate(() => history.pushState(null, '', '/connect/done'))
    await until(async () => (await browser.storage()).session.auth?.user.email === stack.user.email, 'the session')
    await connect.close()
    await page.bringToFront()
    // Chrome brings the panel back with its tab, as it was closed while out of sight.
    panel = await browser.panel()
    await panel.seen('New conversation')
  })

  await test('no errors in the console', () => {
    // Chrome reports the answers 409 "not yet" and 410 "over" as errors.
    const problems = [...panel.log, ...browser.workerLog].filter((line) => !/status of (409|410)/.test(line))
    assert.deepEqual(problems, [])
  })
}
