// Capturing an exact box and comparing the pixels, for each way a page can be enlarged or moved.
import assert from 'node:assert/strict'
import { signIn } from './browser.mjs'
import { pageOverlay, until } from './targets.mjs'

/** Draws an area on the page by mouse. */
export async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2)
  await page.mouse.move(to.x, to.y)
  await page.mouse.up()
}

/** The picture waiting in the panel: its size, and the colours at its corners and on both sides of its middle. */
export const pictureIn = (panel, inset = 0) =>
  panel.evaluate(async (inset) => {
    const image = document.querySelector('[aria-label^="Pictures your"] img')
    if (!image) return null
    await image.decode()
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const { width, height } = canvas
    const at = (x, y) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)].map((v) => (v > 200 ? 1 : v < 55 ? 0 : '?')).join('')
    return {
      width,
      height,
      corners: [at(inset, inset), at(width - 1 - inset, inset), at(inset, height - 1 - inset), at(width - 1 - inset, height - 1 - inset)],
      middle: [at(width / 2 - 2, height / 2 - 2), at(width / 2 + 1, height / 2 - 2), at(width / 2 - 2, height / 2 + 1), at(width / 2 + 1, height / 2 + 1)],
    }
  }, inset)
const COLOURS = ['100', '010', '001', '000'] // red, green, blue, black

export default async function ({ test, stack, site, browser }) {
  const { page } = browser
  await page.goto(site.colours)
  const panel = await browser.openPanel()
  await signIn(panel, stack.user)
  await panel.click('Image')
  const overlay = await pageOverlay(page)
  const setZoom = (zoom) =>
    browser.worker.evaluate(async (zoom) => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
      await chrome.tabs.setZoom(tab.id, zoom)
    }, zoom)

  async function check(scrollTo) {
    await page.evaluate((top) => scrollTo(0, top), scrollTo)
    const { ratio, box } = await page.evaluate(() => ({ ratio: devicePixelRatio, box: document.querySelector('#box').getBoundingClientRect().toJSON() }))
    await panel.click('Capture')
    await until(() => page.evaluate(() => document.activeElement?.tagName === 'QUICKASSIST-LAYER' || document.querySelector('html > :not(head):not(body)')), 'the overlay')
    await drag(page, { x: box.left, y: box.top }, { x: box.right, y: box.bottom })
    await overlay.click('Use this area')
    // With a broken ratio the edge of the box lies within a pixel, which then has a mixed colour.
    const found = await until(() => pictureIn(panel, Number.isInteger(ratio) ? 0 : 1), 'the captured picture')
    assert.ok(Math.abs(found.width - box.width * ratio) <= 1 && Math.abs(found.height - box.height * ratio) <= 1, JSON.stringify({ found, box, ratio }))
    assert.deepEqual(found.middle, COLOURS)
    assert.deepEqual(found.corners, COLOURS)
    await panel.click('Remove Part of the page')
    return `${found.width} × ${found.height}, ratio ${ratio}`
  }
  const scaleOfWindow = page.evaluate(() => devicePixelRatio)

  await test('the picture is exactly the chosen area, on a scrolled page', async () => console.log(`        ${await check(700)}`))
  for (const zoom of [0.75, 1.25, 1.5]) {
    await test(`the same at ${zoom * 100}% browser zoom`, async () => {
      await setZoom(zoom)
      await until(async () => Math.abs((await page.evaluate(() => devicePixelRatio)) - zoom * (await scaleOfWindow)) < 0.02, 'the zoom')
      console.log(`        ${await check(750)}`)
    })
  }
}
