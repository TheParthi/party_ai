// Choosing a part of the real screen, and asking about it.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { until } from '../app.mjs'
import { answered, signIn } from '../steps.mjs'
import { isShown, windowsOf } from '../win32.mjs'

const hidden = Boolean(process.env.QA_HIDDEN_DESKTOP)

export default async function ({ test, stack, app }) {
  const { page, context } = app
  const shown = () => isShown(app)
  const layers = () => context.pages().filter((other) => other !== page && !other.isClosed())
  const capture = async () => {
    await page.getByRole('button', { name: 'Capture', exact: true }).click()
    const layer = await app.windowNamed('capture-0')
    await until(async () => (await windowsOf(app.child.pid)).some(({ title, visible }) => visible && title.startsWith('Choose an area')), 'the layer')
    return layer
  }
  const drag = async (layer, from, to) => {
    await layer.mouse.move(...from)
    await layer.mouse.down()
    await layer.mouse.move(...to, { steps: 5 })
    await layer.mouse.up()
  }

  await test('sign in', async () => {
    await signIn(page, stack.user)
    await page.getByRole('tab', { name: 'Image' }).click()
  })

  await test('Escape takes nothing, and brings the window back', async () => {
    const layer = await capture()
    assert.equal(await shown(), false, 'the window is out of the way')
    await assert.rejects(app.invoke(layer, 'session_auth'), /not allowed/, 'the layer may not ask for the session')
    await layer.keyboard.press('Escape')
    await until(shown, 'the window')
    await until(() => layers().length === 0, 'the layer to close')
    assert.equal(await page.getByRole('list', { name: /Pictures/ }).count(), 0)
  })

  await test('exactly the confirmed area arrives, in the pixels of the screen', async () => {
    const layer = await capture()
    const ratio = await layer.evaluate(() => devicePixelRatio)
    await drag(layer, [100, 120], [500, 320])
    if (hidden) {
      // Windows gives pictures of the visible desktop only, as on a locked screen. The user must be told, and get the window back.
      await layer.keyboard.press('Enter')
      await until(shown, 'the window')
      await page.getByText('Windows did not allow a picture of the screen.').waitFor()
      test.leaveOut('there is nothing to picture on a hidden desktop (the message about it was checked). Set QA_ON_SCREEN=1')
    }
    // Nothing is taken before this.
    assert.equal(await shown(), false)
    const began = Date.now()
    await layer.keyboard.press('Enter')
    await until(shown, 'the window')
    const picture = page.getByRole('list', { name: /Pictures/ }).locator('img')
    await picture.waitFor()
    console.log(`        ${Date.now() - began} ms from confirming to the preview, screen scaling ${ratio * 100}%`)
    const size = await picture.evaluate((image) => [image.naturalWidth, image.naturalHeight])
    assert.deepEqual(size, [Math.round(400 * ratio), Math.round(200 * ratio)])
  })

  await test('nothing is sent until the user asks, and then the model gets the picture', async () => {
    if (hidden) await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../../src-tauri/icons/128x128.png', import.meta.url)))
    const before = stack.provider.requests.length
    await page.waitForTimeout(300)
    assert.equal(stack.provider.requests.length, before)
    await page.getByRole('textbox').fill('What does this show?')
    await page.keyboard.press('Enter')
    await answered(page)
    const parts = stack.provider.requests.at(-1).messages.at(-1).content
    assert.ok(parts.some((part) => part.type === 'image_url' && part.image_url.url.startsWith('data:image/')))
  })
}
