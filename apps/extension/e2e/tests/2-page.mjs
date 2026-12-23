// Working on a web page: the button beside a selection, the right-click menu and the shortcuts.
import assert from 'node:assert/strict'
import { answered, signIn } from '../browser.mjs'
import { PARAGRAPH } from '../site.mjs'
import { pageOverlay, until } from '../targets.mjs'

export const sites = true

export default async function ({ test, stack, browser }) {
  const { page } = browser
  let panel
  // At installation the service worker removes the button, because no site is allowed yet. Let that finish.
  await page.waitForTimeout(500)
  // Settings registers the button after Chrome's permission dialog. This is the same registration.
  await browser.worker.evaluate(() =>
    chrome.scripting.registerContentScripts([{ id: 'selection-button', js: ['content/selection.js'], matches: ['<all_urls>'], runAt: 'document_idle' }]),
  )
  await page.reload()
  const overlay = await pageOverlay(page)
  const select = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    await page.mouse.click(box.x + 40, box.y + 8, { clickCount: 3 })
  }
  const asked = () => JSON.stringify(stack.provider.requests.at(-1)?.messages.at(-1))
  const count = () => stack.provider.requests.length

  await test('the button opens the side panel, and the text waits while the user signs in', async () => {
    // The script of the button starts a moment after the page has loaded.
    await page.waitForTimeout(300)
    await select('#p')
    await overlay.click('Ask QuickAssist about this text')
    panel = await browser.panel()
    await signIn(panel, stack.user)
    await panel.seen('From Closures in depth')
    await panel.click('Remove the text')
  })

  await test('no button without a meaningful selection', async () => {
    await page.locator('h1').click()
    await select('#tiny')
    await select('#field')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
  })

  await test('the button appears beside selected text, sends nothing, and leaves the page usable', async () => {
    const before = count()
    await select('#p')
    await until(async () => (await overlay.names()).length, 'the button')
    assert.deepEqual(await overlay.names(), ['Ask QuickAssist about this text', 'Answer', 'Explain', 'Summarize', 'Hide until this page is reloaded'])
    await page.locator('#b').click()
    assert.equal(await page.locator('#b').textContent(), 'pressed')
    assert.equal(count(), before)
  })

  await test('Escape hides it', async () => {
    await select('#p')
    await until(async () => (await overlay.names()).length, 'the button')
    await page.keyboard.press('Escape')
    await until(async () => (await overlay.names()).length === 0, 'the button to go')
  })

  await test('"Ask" brings the text to the panel and waits for the question', async () => {
    const before = count()
    await select('#p')
    await overlay.click('Ask QuickAssist about this text')
    await panel.seen('From Closures in depth')
    assert.equal(count(), before)
    await panel.fill('Your question about the text', 'What stays alive?')
    await panel.click('Send')
    await answered(panel)
    assert.ok(asked().includes(PARAGRAPH) && asked().includes('What stays alive?'))
  })

  await test('"Explain" sends the text at once', async () => {
    const before = count()
    await select('#p')
    await overlay.click('Explain')
    await until(() => count() === before + 1, 'the request')
    await answered(panel)
    assert.ok(asked().includes(PARAGRAPH))
  })

  await test('the entries of the right-click menu work on the selection', async () => {
    for (const action of ['SUMMARIZE', 'TRANSLATE']) {
      const before = count()
      await select('#p')
      await browser.chooseMenu(action, PARAGRAPH)
      await until(() => count() === before + 1, `the request for ${action}`)
      await answered(panel)
      assert.ok(asked().includes(PARAGRAPH))
    }
  })

  await test('the shortcuts open the right place', async () => {
    await browser.useShortcut('open-coding')
    await until(() => panel.evaluate(() => document.querySelector('[role=tab][aria-selected=true]').textContent === 'Code'), 'Code')
    await page.locator('h1').click()
    await browser.useShortcut('ask-selection')
    await panel.seen('No text is selected')
    await select('#p')
    await browser.useShortcut('ask-selection')
    await panel.seen('From Closures in depth')
  })

  await test('a selected exam question is answered at the length of its marks, which can be changed', async () => {
    await panel.click('New conversation')
    await page.locator('#p').evaluate((element) => (element.textContent = 'Define a closure in one sentence. (1 mark)'))
    await select('#p')
    await browser.useShortcut('answer-selection')
    await until(() => panel.has('Answered as: One mark'), 'the answer')
    await answered(panel)
    assert.match(JSON.stringify(stack.provider.requests.at(-1).messages[0]), /worth one mark/)
    assert.equal((await stack.lastUsage()).category, 'ANSWER')
    await panel.click('Answered as: One mark')
    await panel.click('Ten marks')
    await until(() => panel.has('Answered as: Ten marks'), 'the longer answer')
    await answered(panel)
    assert.match(JSON.stringify(stack.provider.requests.at(-1).messages[0]), /worth ten marks/)
  })

  await test('dismissing the button lasts until the page is reloaded', async () => {
    await select('#p')
    await overlay.click('Hide until this page is reloaded')
    await page.locator('h1').click()
    await select('#p')
    await page.waitForTimeout(300)
    assert.deepEqual(await overlay.names(), [])
  })

  await test('no errors in the consoles', () => {
    // Chrome opens the panel only for a real click. The two menu entries and four shortcuts above were not real.
    const notReal = browser.workerLog.filter((line) => line.includes('may only be called in response to a user gesture'))
    assert.equal(notReal.length, 6)
    assert.deepEqual([...panel.log, ...browser.workerLog.filter((line) => !notReal.includes(line))], [])
  })
}
