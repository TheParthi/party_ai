// Draws the PNG icons from the product mark. Run it only when the mark changes; the results are committed.
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const mark = readFileSync(new URL('../../admin-panel/public/favicon.svg', import.meta.url), 'utf8')
const folder = fileURLToPath(new URL('../public/icons/', import.meta.url))
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chromium' })
const page = await browser.newPage()
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${mark}`)
  await page.screenshot({ path: `${folder}${size}.png`, omitBackground: true })
}
await browser.close()
