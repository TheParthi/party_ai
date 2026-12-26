// A plan that is used up: on the page, in the panel, and the way to the prices.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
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
  const pro = (await stack.admin('GET', '/plans')).find(({ product, name }) => product === 'EXTENSION' && name === 'Pro')
  await stack.admin('PUT', `/plans/${pro.id}`, { name: pro.name, description: pro.description, is_public: true, price: 499, period_days: 30, text_limit: 500, image_limit: 100, audio_minutes: 300 })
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
    await panel.seen('Pro, ₹499')
    const link = await panel.evaluate(() => [...document.querySelectorAll('a')].find((one) => one.textContent.trim() === 'Order')?.href)
    assert.equal(link, `${stack.website}/pricing?plan=${pro.id}`)
    assert.equal(sent(), before)
  })

  await test('the popup says what is left, with the way to more', async () => {
    const popup = await browser.openPopup()
    await popup.seen(/Left: 0 of 1 text, \d+ of \d+ pictures/)
    assert.ok(await popup.has('See plans'))
    if (process.env.QA_SHOTS) writeFileSync(`${process.env.QA_SHOTS}/popup-plans.png`, await popup.screenshot())
    await popup.evaluate(() => window.close())
    await popup.closed()
  })

  // This server takes no payment online, so a plan is ordered and not bought.
  const order = `Order ${pro.name}`
  let prices
  await test('the box on the page shows the plans, and opens the one that is chosen in a new tab', async () => {
    await worker.evaluate(() => chrome.storage.local.set({ showBar: true }))
    await page.waitForTimeout(400)
    const box = await page.locator('#p').boundingBox()
    await page.mouse.click(box.x + 40, box.y + 8, { clickCount: 3 })
    await until(async () => (await overlay.names()).includes('Explain'), 'the bar')
    await overlay.click('Explain')
    await until(async () => USED_UP.test(await overlay.text()), 'the reason')
    await until(async () => (await overlay.names()).includes(order), 'the plans').catch(async (error) => {
      throw new Error(`${error.message}\n${await overlay.text()}\n${browser.workerLog.join('\n')}`)
    })
    assert.match(await overlay.text(), /₹499 for 30 days.*500 text answers, 100 picture answers and 5 hours of listening/)
    if (process.env.QA_SHOTS) await page.screenshot({ path: `${process.env.QA_SHOTS}/box-plans.png` })
    const opened = context.waitForEvent('page')
    await overlay.click(order)
    prices = await opened
    await until(() => prices.url() === `${stack.website}/pricing?plan=${pro.id}`, 'the prices')
  })

  await test('whoever comes back with a plan gets the answer without pressing anything', async () => {
    await stack.admin('POST', `/users/${id}/grants`, { product: 'EXTENSION', text_extra: 5, days: 1 })
    await prices.close()
    await page.bringToFront()
    await until(async () => (await overlay.names()).includes('Copy the answer'), 'the answer on the page', 20_000)
    await allow(free.text_limit)
  })
}
