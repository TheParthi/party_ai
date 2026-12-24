// A plan that is used up: on the page, in the panel, and the way to the prices.
import assert from 'node:assert/strict'
import { answered, ask, signIn } from '../browser.mjs'
import { pageOverlay, until } from '../targets.mjs'

export const sites = true

export default async function ({ test, stack, browser }) {
  const { page, worker, context } = browser
  const person = { email: 'ravi@example.com', full_name: 'Ravi Kumar', password: `Ravi-${stack.password}` }
  const { id } = await stack.admin('POST', '/users', person)
  const free = (await stack.admin('GET', '/plans')).find(({ product, is_free }) => product === 'EXTENSION' && is_free)
  const allow = (text_limit) =>
    stack.admin('PUT', `/plans/${free.id}`, { name: free.name, description: free.description, is_public: true, period_days: free.period_days, text_limit, image_limit: free.image_limit, audio_minutes: free.audio_minutes })
  await allow(1)
  const overlay = await pageOverlay(page)
  const panel = await browser.openPanel()
  await signIn(panel, person)
  const USED_UP = /You have used all 1 answers to text of your plan\. They start anew on/
  const sent = () => stack.provider.requests.length

  await test('the answer that the plan still covers arrives, and Usage says what is left', async () => {
    await ask(panel, 'What is a closure?')
    await answered(panel)
    await panel.click('Menu')
    await panel.click('Usage')
    await panel.seen('Used up')
    assert.match(await panel.text(), /1 of 1/)
    await panel.click('Back to the conversation')
  })

  await test('the next one is refused in the panel, before any provider is asked', async () => {
    const before = sent()
    await ask(panel, 'And a promise?')
    await until(async () => USED_UP.test(await panel.text()), 'the reason')
    const link = await panel.evaluate(() => [...document.querySelectorAll('a')].find((one) => one.textContent.trim() === 'See plans')?.href)
    assert.equal(link, `${stack.website}/pricing`)
    assert.equal(sent(), before)
  })

  await test('the answer on the page says the same, and opens the prices in a new tab', async () => {
    await worker.evaluate(async () => {
      chrome.permissions.getAll = async () => ({ origins: ['*://*/*'] })
      await chrome.storage.local.set({ showBar: true })
      chrome.permissions.onAdded.dispatch({ origins: ['<all_urls>'] })
    })
    await until(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length === 1), 'the registration')
    await page.waitForTimeout(400)
    const box = await page.locator('#p').boundingBox()
    await page.mouse.click(box.x + 40, box.y + 8, { clickCount: 3 })
    await until(async () => (await overlay.names()).includes('Explain'), 'the bar')
    await overlay.click('Explain')
    await until(async () => USED_UP.test(await overlay.text()), 'the reason')
    const opened = context.waitForEvent('page')
    await overlay.click('See plans')
    const prices = await opened
    await until(() => prices.url() === `${stack.website}/pricing`, 'the prices')
    await prices.close()
  })

  await test('a payment or a gift works at once', async () => {
    await stack.admin('POST', `/users/${id}/grants`, { product: 'EXTENSION', text_extra: 5, days: 1 })
    await page.bringToFront()
    await overlay.click('Try again')
    await until(async () => (await overlay.names()).includes('Copy the answer'), 'the answer on the page', 20_000)
    await allow(free.text_limit)
  })
}
