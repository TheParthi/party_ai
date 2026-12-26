// The answer box on a page: where it goes, how large it is, formulas, a dialog of the page, and a PDF.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { signIn } from '../browser.mjs'
import { drag } from '../capture.mjs'
import { pageOverlay, until } from '../targets.mjs'

export const sites = true

export default async function ({ test, stack, browser, site }) {
  const { page } = browser
  await signIn(await browser.openPanel(), stack.user)
  await page.bringToFront()
  let overlay = await pageOverlay(page)
  const open = async (url, size) => {
    await page.setViewportSize(size)
    await page.goto(url)
    await page.waitForTimeout(400)
    overlay = await pageOverlay(page)
  }
  /** Selects the whole element, after scrolling it to `top` pixels below the upper edge of the window. */
  const select = (selector, top) =>
    page.evaluate(
      ([selector, top]) => {
        const element = document.querySelector(selector)
        if (top !== undefined) scrollBy(0, element.getBoundingClientRect().top - top)
        getSelection().selectAllChildren(element)
      },
      [selector, top],
    )
  const selected = () =>
    page.evaluate(() => {
      const { left, right, top, bottom } = getSelection().getRangeAt(0).getBoundingClientRect()
      return { left, right, top, bottom }
    })
  const written = () => until(async () => (await overlay.names()).includes('Copy the answer'), 'the answer on the page', 20_000)
  const answer = async (keys = 'Alt+a') => {
    await page.keyboard.press(keys)
    await written()
    // It rises a few pixels while it appears.
    await page.waitForTimeout(250)
    return overlay.area('box')
  }
  const close = async () => {
    await overlay.click('Close')
    await until(async () => !(await overlay.area('box')), 'the answer to go')
  }
  const isClear = (box, text) => box.bottom <= text.top || box.top >= text.bottom || box.right <= text.left || box.left >= text.right
  const shot = async (name) => process.env.QA_SHOTS && writeFileSync(`${process.env.QA_SHOTS}/${name}.png`, await page.screenshot())

  await test('the box starts under the text, at its left edge, and draws the formulas of the answer', async () => {
    await open(site.test, { width: 1000, height: 700 })
    await select('#m', 60)
    const [box, text] = [await answer(), await selected()]
    assert.ok(Math.abs(box.left - text.left) < 2 && box.top >= text.bottom, JSON.stringify([box, text]))
    const words = await overlay.text()
    assert.ok(words.includes('quadratic formula') && words.includes('costs $5'), words)
    // The source of a formula stays in it for screen readers, without the signs around it. Chrome does not show it.
    assert.ok(!/\$\$|\$a|\$O|\\\(|\\\)/.test(words), words)
    await until(async () => (await overlay.count('math')) === 4, 'the four formulas')
    assert.ok(await overlay.area('formula'), 'the formula on a line of its own')
    // Without a dialog or a popover of the page, the box is no popover either: the page's rules for them do not reach it.
    assert.equal(await page.evaluate(() => document.querySelector(':popover-open')), null)
    await shot('box-formulas')
    await close()
  })

  await test('formulas that Chrome or KaTeX cannot draw alone are drawn or shown as written, and the answer goes on', async () => {
    await open(site.test, { width: 1000, height: 900 })
    await select('#h', 60)
    await answer()
    await until(async () => (await overlay.count('math')) === 6, 'the six formulas')
    const words = await overlay.text()
    assert.ok(words.includes('ℝ') && words.includes('𝐛'), words)
    assert.ok(words.includes('\\begin{array}{{c}}1\\end{array}') && words.includes('That was the last line'), words)
    await shot('box-hard-formulas')
    await close()
  })

  await test('in a low window it goes where the text stays readable, and "Make bigger" puts it in the middle', async () => {
    await open(site.test, { width: 1000, height: 520 })
    await select('#p', 236)
    const [box, text] = [await answer(), await selected()]
    assert.ok(isClear(box, text), JSON.stringify([box, text]))
    assert.ok(Math.abs(box.left - text.left) < 2 && box.top >= 0 && box.bottom <= 520, JSON.stringify([box, text]))
    await shot('box-low-window')
    await overlay.click('Make bigger')
    const big = await until(async () => {
      const now = await overlay.area('box')
      return now.width > 700 && now
    }, 'the box to grow')
    assert.ok(Math.abs((big.left + big.right) / 2 - 500) < 12, JSON.stringify(big))
    await overlay.click('Make smaller')
    await until(async () => {
      const now = await overlay.area('box')
      return Math.abs(now.left - box.left) < 2 && Math.abs(now.width - box.width) < 2
    }, 'the box to be back at the text')
    await close()
  })

  await test('beside a problem that is as high as the window, the program gets the room next to it', async () => {
    await open(site.problem, { width: 1366, height: 650 })
    await select('#s')
    const [box, text] = [await answer('Alt+c'), await selected()]
    assert.ok(box.left >= text.right && box.top >= 0 && box.bottom <= 650, JSON.stringify([box, text]))
    assert.ok(box.width > 700 && box.height > 300, JSON.stringify(box))
    await shot('box-beside')
    await close()
  })

  await test('in a dialog of the page the box is in front and can be used', async () => {
    await open(site.test, { width: 1000, height: 700 })
    await page.evaluate(() => document.querySelector('#g').showModal())
    await select('#q')
    const [box, text] = [await answer(), await selected()]
    assert.ok(isClear(box, text), JSON.stringify([box, text]))
    await shot('box-dialog')
    // Chrome lets nobody press what is behind a dialog of this kind.
    await close()
    assert.equal(await page.evaluate(() => document.querySelector('#g').open), true)
  })

  await test('when the page closes its dialog, the box stays, hides and comes back with Alt+H, and closes', async () => {
    await open(site.test, { width: 1000, height: 700 })
    await page.evaluate(() => document.querySelector('#g').showModal())
    await select('#q')
    await answer()
    // In the dialog, the box is in the top layer with it.
    assert.notEqual(await page.evaluate(() => document.querySelector(':popover-open')?.tagName), undefined)
    await page.evaluate(() => document.querySelector('#g').close())
    await until(async () => ((await overlay.area('box'))?.width ?? 0) > 0, 'the box outside the dialog')
    assert.equal(await page.evaluate(() => document.querySelector(':popover-open')), null)
    assert.ok((await overlay.names()).includes('Copy the answer'), 'the answer is still there')
    await page.keyboard.press('Alt+h')
    await until(async () => !(await overlay.area('box')), 'the box to hide')
    await page.keyboard.press('Alt+h')
    await until(async () => ((await overlay.area('box'))?.width ?? 0) > 0, 'the box to come back')
    await close()
  })

  await test('in a PDF the box says why nothing was read, the capture answers, and so does the right-click menu', async () => {
    await open(site.pdf, { width: 1000, height: 700 })
    await page.waitForTimeout(1_500)
    const before = stack.provider.requests.length
    await browser.useShortcut('answer-selection')
    await until(async () => (await overlay.text()).includes('selected in a PDF'), 'the reason')
    assert.equal(stack.provider.requests.length, before)
    await shot('box-pdf')
    await overlay.click('Capture part of the page')
    await until(async () => (await overlay.text()).includes('The answer comes when you let go'), 'the overlay')
    await drag(page, { x: 320, y: 110 }, { x: 900, y: 240 })
    await written()
    assert.equal((await stack.lastUsage()).task_type, 'IMAGE')
    assert.ok((await overlay.area('box')).top >= 240)
    await close()
    await browser.chooseMenu('EXPLAIN', 'Explain ACID in the words of a beginner.')
    await written()
    assert.ok(JSON.stringify(stack.provider.requests.at(-1).messages.at(-1)).includes('words of a beginner'))
    assert.equal((await stack.lastUsage()).category, 'EXPLAIN')
    await close()
  })

  await test('no errors in the console', () => {
    assert.deepEqual(browser.workerLog, [])
  })
}
