// Makes public/preview.png, the picture that chats show beside a link to the website, from the first screen itself.
//   npm run preview:picture --workspace @quickassist/website        after a change of that screen
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { startSite } from './site.mjs'

const { website, context, test, finish } = await startSite({ name: 'preview', port: 5307 })

await test('the picture shows the question and the whole answer', async () => {
  const page = await context.browser().newPage({
    viewport: { width: 800, height: 420 },
    deviceScaleFactor: 1.5, // 1200 by 630, the size that chats expect
    reducedMotion: 'reduce',
  })
  await page.goto(website)
  const answer = page.getByText('Party is an AI assistant.')
  await answer.waitFor()
  // Nobody can press anything in a picture.
  await page.addStyleTag({
    content: `header.page > :not(:first-child), main p ~ div:has(> a) { display: none !important }
      section:has(h1) { padding-top: 0 !important }`,
  })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  const box = await page.getByText('One Party lives in').boundingBox()
  assert.ok(box.y + box.height < 400, `the answer ends at ${box.y + box.height}, too low for the picture`)
  await page.screenshot({ path: fileURLToPath(new URL('../public/preview.png', import.meta.url)) })
})
await finish()
