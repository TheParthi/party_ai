// Working on a web page: the bar under a selection, the answer below it, the shortcuts, and a panel for one tab.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { answered, signIn } from '../browser.mjs'
import { drag } from '../capture.mjs'
import { PARAGRAPH } from '../site.mjs'
import { pageOverlay, until } from '../targets.mjs'

export const sites = true
const BAR = ['Answer', 'Explain', 'Summarize', 'Write a program for this', 'Ask about this text in the panel', 'More']

export default async function ({ test, stack, browser, site }) {
  const { page, worker } = browser
  let panel
  const overlay = await pageOverlay(page)
  const select = async (selector, on = page) => {
    const box = await on.locator(selector).boundingBox()
    await on.mouse.click(box.x + 40, box.y + 8, { clickCount: 3 })
  }
  const bar = (on = overlay) => until(async () => (await on.names()).includes('Answer'), 'the bar')
  const asked = () => JSON.stringify(stack.provider.requests.at(-1)?.messages.at(-1))
  const count = () => stack.provider.requests.length
  const written = () => until(async () => (await overlay.names()).includes('Copy the answer'), 'the answer on the page', 20_000)
  const close = async () => {
    await overlay.click('Close')
    await until(async () => !(await overlay.area('box')), 'the answer to go')
  }
  const shot = async (name) => process.env.QA_SHOTS && writeFileSync(`${process.env.QA_SHOTS}/${name}.png`, await page.screenshot())

  await test('selecting text shows nothing until the user turns the bar on, also in a page that is open already', async () => {
    await page.waitForTimeout(500)
    await select('#p')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
    // The state after Chrome's own dialog, which a test cannot press. This copy has the rights from its manifest.
    await worker.evaluate(() => {
      chrome.permissions.getAll = async () => ({ origins: ['*://*/*'] })
      chrome.permissions.onAdded.dispatch({ origins: ['<all_urls>'] })
    })
    await until(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length === 1), 'the registration')
    await page.waitForTimeout(300)
    await select('#p')
    await page.waitForTimeout(400)
    assert.deepEqual(await overlay.names(), [])
    await worker.evaluate(() => chrome.storage.local.set({ showBar: true }))
    await page.waitForTimeout(400)
    await select('#p')
    await bar()
    assert.deepEqual(await overlay.names(), BAR)
    const [place, text] = [await overlay.area('bar'), await page.locator('#p').boundingBox()]
    assert.ok(place.top >= text.y + text.height - 6 && place.top < text.y + text.height + 24, JSON.stringify([place, text]))
    await shot('bar')
  })

  await test('without a session the answer says so, and the text waits in the panel for the sign-in', async () => {
    await overlay.click('Explain')
    await until(async () => (await overlay.text()).includes('Sign in to QuickAssist first.'), 'the reason')
    await shot('sign-in')
    await overlay.click('Sign in')
    panel = await browser.panel()
    await signIn(panel, stack.user, 'Explain this text.')
    await answered(panel)
    await panel.click('New conversation')
  })

  await test('no bar without a meaningful selection', async () => {
    await page.locator('h1').click()
    await select('#tiny')
    await select('#field')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
  })

  await test('the bar sends nothing, leaves the page usable, follows scrolling, and goes with Escape', async () => {
    const before = count()
    await select('#p')
    await bar()
    await page.locator('#b').click()
    assert.equal(await page.locator('#b').textContent(), 'pressed')
    await select('#p')
    await bar()
    const { top } = await overlay.area('bar')
    await page.mouse.wheel(0, 40)
    await until(async () => Math.abs(top - (await overlay.area('bar')).top - 40) < 2, 'the bar to follow the text')
    await page.keyboard.press('Escape')
    await until(async () => (await overlay.names()).length === 0, 'the bar to go')
    await page.mouse.wheel(0, -40)
    assert.equal(count(), before)
  })

  await test('"Answer" shows the answer below the text, in a wide box because it has a program', async () => {
    const before = count()
    await select('#p')
    await overlay.click('Answer')
    await written()
    // The first request asks a model which kind of question this is, because the text itself does not tell.
    assert.equal(count(), before + 2)
    assert.match(JSON.stringify(stack.provider.requests.at(-2).messages[0]), /kind/i)
    assert.ok(asked().includes(PARAGRAPH))
    const words = await overlay.text()
    for (const part of ['Closures', 'function', 'counter()', 'second']) assert.ok(words.includes(part), part)
    const [box, text] = [await overlay.area('box'), await page.locator('#p').boundingBox()]
    assert.ok(box.top >= text.y + text.height - 6 && box.bottom <= 700, JSON.stringify(box))
    assert.ok(box.width > 700, `${box.width} px wide`)
    await shot('answer-code')
    assert.equal(JSON.stringify(await page.evaluate(() => document.body.innerText)).includes('remembers count between calls'), false)
  })

  await test('selecting inside the answer does not bring the bar, and the box can be moved and closed', async () => {
    const { left, top } = await overlay.area('head')
    await page.mouse.click(left + 100, top + 100, { clickCount: 2 })
    await page.waitForTimeout(200)
    assert.equal(await overlay.area('bar'), null)
    await page.mouse.move(left + 60, top + 15)
    await page.mouse.down()
    await page.mouse.move(left + 100, top - 35, { steps: 4 })
    await page.mouse.up()
    const moved = await overlay.area('box')
    assert.ok(Math.abs(moved.left - left - 40) < 3 && Math.abs(moved.top - top + 50) < 3, JSON.stringify(moved))
    await page.keyboard.press('Escape')
    await until(async () => !(await overlay.area('box')), 'the answer to go')
  })

  await test('the shortcuts of the user work on the page, at once after they are changed', async () => {
    await page.locator('#p').evaluate((element) => {
      // The scripted provider answers with a program to everything about closures, and the title is sent too.
      document.title = document.querySelector('h1').textContent = 'Countries'
      element.textContent = 'Name the capital city of France please.'
    })
    await select('#p')
    await page.keyboard.press('Alt+a')
    await written()
    assert.ok(asked().includes('capital city of France'))
    assert.equal((await stack.lastUsage()).category, 'ANSWER')
    assert.ok((await overlay.area('box')).width < 500)
    await shot('answer-text')
    await close()
    await worker.evaluate(() => chrome.storage.local.set({ keys: { 'explain-selection': 'Ctrl+Shift+Y', 'answer-selection': null } }))
    await page.waitForTimeout(400)
    const before = count()
    await select('#p')
    await page.keyboard.press('Alt+a')
    await page.waitForTimeout(400)
    assert.equal(count(), before)
    await page.keyboard.press('Control+Shift+y')
    await written()
    assert.equal((await stack.lastUsage()).category, 'EXPLAIN')
    await close()
    await worker.evaluate(() => chrome.storage.local.set({ keys: {} }))
    await page.waitForTimeout(400)
    await page.evaluate(() => getSelection().removeAllRanges())
    await page.keyboard.press('Alt+s')
    await until(async () => (await overlay.text()).includes('Select some text on the page first.'), 'the hint')
    await close()
  })

  await test('an answer can be stopped, and closing the box stops it too', async () => {
    await page.locator('#p').evaluate((element) => (element.textContent = 'Count slowly to two hundred.'))
    await select('#p')
    await overlay.click('Answer')
    await until(async () => (await overlay.text()).includes('Sentence number 5.'), 'the first words')
    await shot('answer-writing')
    await overlay.click('Stop')
    await until(async () => (await overlay.text()).includes('Stopped before the end.'), 'the end')
    assert.ok(!(await overlay.text()).includes('Sentence number 200.'))
    await overlay.click('Try again')
    await until(async () => (await overlay.text()).includes('Sentence number 5.'), 'the first words again')
    await close()
    // Both of them, whatever the order of their times: the clock of Docker Desktop can step back.
    const cancelled = async () => (await stack.admin('GET', '/usage?limit=20')).items.filter(({ category, status }) => category === 'ANSWER' && status === 'CANCELLED').length
    await until(async () => (await cancelled()) === 2, 'both requests to end')
  })

  await test('without the bar a shortcut answers, and Alt+H hides the answer and brings it back while it is written', async () => {
    await worker.evaluate(() => chrome.storage.local.set({ showBar: false }))
    await page.waitForTimeout(400)
    await select('#p')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
    await page.keyboard.press('Alt+a')
    await until(async () => (await overlay.text()).includes('Sentence number 5.'), 'the first words')
    const place = await overlay.area('box')
    await page.keyboard.press('Alt+h')
    await until(async () => !(await overlay.area('box')), 'the answer to hide')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
    await shot('hidden')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Alt+h')
    // It rises a few pixels while it appears.
    await until(async () => {
      const again = await overlay.area('box')
      return again?.left === place.left && again.top === place.top
    }, 'the answer to be back in its place')
    assert.ok((await overlay.text()).includes('Sentence number 8.'), 'it was written meanwhile')
    await panel.press('h', 'KeyH', 1)
    await until(async () => !(await overlay.area('box')), 'the answer to hide from the panel')
    await page.keyboard.press('Alt+h')
    await close()
    await worker.evaluate(() => chrome.storage.local.set({ showBar: true }))
    await page.waitForTimeout(400)
  })

  await test('a problem of the AI service is explained in the box', async () => {
    await page.locator('#p').evaluate((element) => (element.textContent = 'Now fail please, exactly here.'))
    await select('#p')
    await overlay.click('Answer')
    await until(async () => (await overlay.names()).includes('Try again'), 'the problem')
    await shot('answer-problem')
    await close()
  })

  await test('a part of the page is answered below it as soon as it is drawn, without the panel or a button', async () => {
    const before = count()
    await page.locator('h1').click()
    await page.keyboard.press('Alt+x')
    await until(async () => (await overlay.text()).includes('The answer comes when you let go'), 'the overlay')
    await shot('capture-start')
    await page.keyboard.press('Escape')
    await until(async () => !(await overlay.text()).includes('let go'), 'the overlay to go')
    assert.equal(await overlay.area('box'), null)
    await page.keyboard.press('Alt+x')
    await until(async () => (await overlay.text()).includes('The answer comes when you let go'), 'the overlay')
    await drag(page, { x: 170, y: 60 }, { x: 620, y: 210 })
    await written()
    assert.equal(count(), before + 1)
    const record = await stack.lastUsage()
    assert.deepEqual([record.task_type, record.category, record.status], ['IMAGE', 'QUESTION', 'SUCCESS'])
    const sent = stack.provider.requests.at(-1).messages.at(-1).content.find(({ type }) => type === 'image_url').image_url.url
    if (process.env.QA_SHOTS) writeFileSync(`${process.env.QA_SHOTS}/captured.bin`, Buffer.from(sent.split(',')[1], 'base64'))
    const box = await overlay.area('box')
    assert.ok(box.top >= 210, JSON.stringify(box))
    await shot('capture-answer')
    assert.ok(!(await panel.has('Remove Part of the page')), 'the panel has nothing to do with it')
    assert.deepEqual(Object.keys((await browser.storage()).session).filter((name) => /^(picture|capture|intent):/.test(name)), [])
    await close()
  })

  await test('the menu "More", the right-click menu and "Continue in the panel"', async () => {
    await page.locator('#p').evaluate((element, text) => (element.textContent = text), 'Two counters keep their own value.')
    await select('#p')
    await overlay.click('More')
    await until(async () => (await overlay.names()).includes('Translate'), 'the menu')
    await shot('more')
    await overlay.click('Translate')
    await written()
    assert.equal((await stack.lastUsage()).category, 'TRANSLATE')
    await close()
    await select('#p')
    await browser.chooseMenu('SUMMARIZE', 'Two counters keep their own value.')
    await written()
    assert.equal((await stack.lastUsage()).category, 'SUMMARIZE')
    await overlay.click('Continue in the panel')
    await panel.seen('Two counters keep their own value.')
    assert.equal(await overlay.area('box'), null)
  })

  await test('"Ask" brings the text to the panel and waits for the question', async () => {
    const before = count()
    await panel.click('New conversation')
    await select('#p')
    await overlay.click('Ask about this text in the panel')
    await panel.seen('From Countries')
    assert.equal(count(), before)
    await panel.fill('Your question about the text', 'What stays alive?')
    await panel.click('Send')
    await answered(panel)
    assert.ok(asked().includes('What stays alive?'))
  })

  await test('the panel stays with its tab: another tab has none, and it comes back as it was', async () => {
    const other = await browser.context.newPage()
    await other.goto(`${site.url}?other`)
    const visible = () => panel.evaluate(() => document.visibilityState)
    await until(async () => (await visible()) === 'hidden', 'the panel to be hidden in the other tab')
    const open = () => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).map(({ documentUrl }) => documentUrl))
    assert.equal((await open()).length, 1)
    // The bar works there without the panel.
    const there = await pageOverlay(other)
    await select('#p', other)
    await bar(there)
    await there.click('Summarize')
    await until(async () => (await there.names()).includes('Copy the answer'), 'the answer in the other tab', 20_000)
    assert.equal(await visible(), 'hidden')
    await other.close()
    await page.bringToFront()
    await until(async () => (await visible()) === 'visible', 'the panel to be back')
    await panel.seen('What stays alive?')
  })

  await test('Alt+Q hides the panel and shows it again, and the panel hides itself for the same keys', async () => {
    await page.waitForTimeout(1_600)
    await page.locator('h1').click()
    await page.keyboard.press('Alt+q')
    await panel.closed()
    await page.keyboard.press('Alt+q')
    panel = await browser.panel()
    await panel.seen('New conversation')
    await panel.press('q', 'KeyQ', 1)
    await panel.closed()
    const popup = await browser.openPopup()
    await popup.click('Open the assistant*')
    panel = await browser.panel()
    await panel.seen('New conversation')
    await popup.closed()
    // A panel that has just opened does not hide, see shared/intents.ts.
    await page.waitForTimeout(1_600)
    const again = await browser.openPopup()
    await again.click('Hide the assistant*')
    await panel.closed()
  })

  await test('dismissing the bar lasts until the page is reloaded', async () => {
    await select('#p')
    await overlay.click('More')
    await overlay.click('Hide until this page is reloaded')
    await page.locator('h1').click()
    await select('#p')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
    await page.reload()
    await page.waitForTimeout(400)
    await select('#p')
    await bar(await pageOverlay(page))
  })

  await test('no errors in the consoles', () => {
    assert.deepEqual([...panel.log, ...browser.workerLog], [])
  })
}
