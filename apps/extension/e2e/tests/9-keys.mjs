// A key that the user gave to Party does only that: neither the page nor the browser acts on it too.
import assert from 'node:assert/strict'
import { pageOverlay, until } from '../targets.mjs'

export const sites = true
const [ALT, CONTROL] = [1, 2]

export default async function ({ test, browser, site }) {
  const { page, worker, context } = browser
  // The state after Chrome's own dialog, which a test cannot press. This copy has the rights from its manifest.
  await worker.evaluate(() => {
    chrome.permissions.getAll = async () => ({ origins: ['*://*/*'] })
    chrome.permissions.onAdded.dispatch({ origins: ['<all_urls>'] })
  })
  await until(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length === 1), 'the registration')
  await page.goto(site.keys)
  await page.waitForTimeout(400)
  const overlay = await pageOverlay(page)
  const input = await context.newCDPSession(page)
  /** The events that Windows and Chrome make of a key which is held down: with Alt the letter comes as a character of the system. */
  async function hold(letter, modifiers, { repeats = 2 } = {}) {
    const key = { modifiers, code: `Key${letter.toUpperCase()}`, key: letter, windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0), isSystemKey: modifiers === ALT }
    for (let time = 0; time <= repeats; time += 1) {
      await input.send('Input.dispatchKeyEvent', { ...key, type: 'rawKeyDown', autoRepeat: time > 0 })
      if (modifiers === ALT) await input.send('Input.dispatchKeyEvent', { ...key, type: 'char', text: letter, unmodifiedText: letter, autoRepeat: time > 0 })
    }
    await input.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' })
  }
  const select = async (frame) => {
    const box = await frame.locator('#p').boundingBox()
    await page.mouse.click(box.x + 40, box.y + 8, { clickCount: 3 })
  }
  const seen = async (code, frame = page) => (await frame.evaluate(() => window.seen.splice(0))).filter((event) => event.endsWith(code))
  const opened = (title) => until(async () => (await overlay.text()).includes(title) && (await overlay.text()).includes('Sign in to Party first.'), `the box "${title}"`)
  const close = async () => {
    await overlay.click('Close')
    await until(async () => !(await overlay.area('box')), 'the box to go')
  }
  const setKeys = async (keys) => {
    await worker.evaluate((keys) => chrome.storage.local.set({ keys }), keys)
    await page.waitForTimeout(400)
  }

  await test('a key that is held down answers once, and the page sees nothing of it', async () => {
    await select(page)
    await seen('')
    await hold('e', ALT)
    await opened('Explanation')
    assert.deepEqual(await seen('KeyE'), [])
    await close()
  })

  await test('an access key of the page with the same letter stays quiet, and the others still work', async () => {
    const pressed = (name) => page.locator(`button[accesskey=${name}]`).getAttribute('data-pressed')
    assert.equal(await pressed('e'), null)
    await hold('m', ALT, { repeats: 0 })
    assert.equal(await pressed('m'), '1')
    assert.equal(await page.locator('[accesskey]').count(), 2)
  })

  await test('keys of the browser can be chosen, also while somebody types', async () => {
    await setKeys({ 'answer-selection': 'Ctrl+P', 'summarize-selection': 'Ctrl+S', 'explain-selection': null })
    await page.locator('#field').fill('What is a closure?')
    await page.locator('#field').selectText()
    await seen('')
    await hold('p', CONTROL)
    await opened('Answer')
    assert.deepEqual(await seen('KeyP'), [])
    assert.equal(await page.locator('#field').inputValue(), 'What is a closure?')
    await close()
    // Alt+E belongs to nobody now, so the page has it back.
    await hold('e', ALT, { repeats: 0 })
    assert.equal(await page.locator('button[accesskey=e]').getAttribute('data-pressed'), '1')
    assert.ok((await seen('KeyE')).length >= 2)
    await setKeys({})
  })

  await test('the keys work inside frames, and the answer comes on the page', async () => {
    for (const name of ['same', 'other', 'editor']) {
      const frame = page.frame({ name })
      await select(frame)
      if (name !== 'editor') await seen('', frame)
      // The frame learns the keys when the mouse comes in. Nobody is faster from the mouse to the keyboard than this.
      await page.waitForTimeout(150)
      await hold('s', ALT)
      await opened('Summary')
      if (name !== 'editor') assert.deepEqual(await seen('KeyS', frame), [], name)
      const [box, around] = [await overlay.area('box'), await page.locator(`iframe[name=${name}]`).boundingBox()]
      assert.ok(box.left < around.x + around.width && box.left + box.width > around.x, `${name}: ${JSON.stringify([box, around])}`)
      await close()
    }
  })

  await test('no errors in the console of the service worker', () => assert.deepEqual(browser.workerLog, []))
}
