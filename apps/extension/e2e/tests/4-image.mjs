// Image intelligence: choosing an area, files, questions with pictures, and what happens to the pictures afterwards.
import assert from 'node:assert/strict'
import { drag, pictureIn } from '../capture.mjs'
import { answered, ask, signIn } from '../browser.mjs'
import { pageOverlay, until } from '../targets.mjs'

// Playwright's fixed page size is not what Chrome captures, so the window decides the size here.
export const options = { scale: 1 }

export default async function ({ test, stack, site, browser, restart }) {
  const { page } = browser
  let panel = await browser.openPanel()
  await signIn(panel, stack.user)
  const overlay = await pageOverlay(page)
  const count = () => stack.provider.requests.length
  const pictures = () =>
    stack.provider.requests
      .at(-1)
      .messages.flatMap(({ content }) => (Array.isArray(content) ? content : []))
      .filter(({ type }) => type === 'image_url')
      .map(({ image_url }) => image_url.url)
  const usage = stack.lastUsage
  const uploads = () => panel.requests.filter(({ url }) => url.endsWith('/answer/image')).length
  const draw = async (from = { x: 200, y: 100 }, to = { x: 500, y: 300 }) => {
    await until(async () => page.evaluate(() => document.documentElement.children.length > 2), 'the overlay')
    await drag(page, from, to)
  }
  /** Puts pictures into the file field the way the file dialog does. */
  const give = (files, how = 'choose') =>
    panel.evaluate(
      async (files, how) => {
        const data = new DataTransfer()
        for (const { name, type, width = 300, height = 200, noise, text } of files) {
          if (text) {
            data.items.add(new File([text], name, { type }))
            continue
          }
          const canvas = new OffscreenCanvas(width, height)
          const context = canvas.getContext('2d')
          context.fillStyle = '#c00'
          context.fillRect(0, 0, width, height)
          if (noise) {
            const pixels = context.createImageData(width, height)
            for (let i = 0; i < pixels.data.length; i += 65_536) crypto.getRandomValues(pixels.data.subarray(i, i + 65_536))
            for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = 255
            context.putImageData(pixels, 0, 0)
          }
          data.items.add(new File([await canvas.convertToBlob({ type })], name, { type }))
        }
        const field = document.querySelector('textarea')
        if (how === 'paste') field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
        else if (how === 'drop') field.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
        else {
          const input = document.querySelector('input[type=file]')
          input.files = data.files
          input.dispatchEvent(new Event('change', { bubbles: true }))
        }
      },
      files,
      how,
    )

  await test('an area is chosen on the page, adjusted, and shown before anything is sent', async () => {
    const before = count()
    await panel.click('Image')
    await panel.click('Capture')
    await panel.seen('Choose an area on the page.')
    await draw()
    assert.deepEqual(await overlay.names(), ['Cancel', 'Use this area'])
    assert.equal(await pictureIn(panel), null) // nothing is captured before it is confirmed
    await drag(page, { x: 500, y: 300 }, { x: 600, y: 350 }) // the lower right handle
    await drag(page, { x: 300, y: 200 }, { x: 290, y: 190 }) // the whole area
    await overlay.click('Use this area')
    await panel.seen('400 × 250 pixels')
    await panel.click('View Part of the page')
    await panel.seen('Show actual size')
    await panel.click('Close')
    assert.equal(count(), before)
    assert.equal(uploads(), 0)
  })

  await test('the area can be chosen again, and cancelled from the page and from the panel', async () => {
    await panel.click('Capture again')
    await draw({ x: 100, y: 100 }, { x: 220, y: 180 })
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Enter')
    await panel.seen('130 × 80 pixels')
    await panel.click('Capture again')
    await panel.seen('Choose an area on the page.')
    await page.keyboard.press('Escape')
    await panel.gone('Cancel')
    await panel.click('Capture again')
    await panel.seen('Choose an area on the page.')
    await panel.click('Cancel')
    await until(async () => (await overlay.names()).length === 0, 'the overlay to go')
    await panel.seen('130 × 80 pixels')
  })

  await test('a question about the picture is answered by a model that sees it', async () => {
    await ask(panel, 'Which colour is this?', 'Your question about the picture')
    await answered(panel)
    await panel.seen('You asked: Which colour is this?')
    assert.equal(pictures().length, 1)
    assert.match(pictures()[0], /^data:image\/png;base64,/)
    const record = await usage()
    assert.equal(record.task_type, 'IMAGE')
    assert.equal(record.category, 'ASK')
    assert.equal(record.status, 'SUCCESS')
  })

  await test('a follow-up sends the picture again, and a new answer does too', async () => {
    await panel.seen('Sent again with your next question')
    await ask(panel, 'And its shape?', 'Your question about the picture')
    await answered(panel)
    assert.equal(pictures().length, 1)
    assert.ok(JSON.stringify(stack.provider.requests.at(-1)).includes('Which colour is this?'))
    const before = count()
    await panel.click('Write the answer again')
    await until(() => count() > before, 'the request')
    await answered(panel)
    assert.equal(pictures().length, 1)
  })

  await test('each kind of picture has its own action', async () => {
    const actions = { 'Explain a diagram': 'DIAGRAM', 'Read a chart or table': 'CHART', 'Solve the mathematics': 'MATH', 'Explain the code': 'CODE', 'Explain an error': 'ERROR' }
    for (const [label, category] of Object.entries(actions)) {
      await panel.click('More actions')
      await panel.click(label)
      await until(async () => (await usage()).category === category, category)
      await answered(panel)
      assert.match((await usage()).prompt_template, new RegExp(`^image\\.${category.toLowerCase()}@`))
    }
    await panel.click('Copy the text')
    await until(async () => (await usage()).category === 'EXTRACT_TEXT', 'EXTRACT_TEXT')
    await answered(panel)
  })

  await test('PNG, JPEG and WebP files are taken, by choosing, pasting and dropping', async () => {
    await panel.click('New conversation')
    await give([{ name: 'a.png', type: 'image/png' }])
    await panel.seen('a.png')
    await give([{ name: 'b.jpg', type: 'image/jpeg' }], 'paste')
    await panel.seen('b.jpg')
    await give([{ name: 'c.webp', type: 'image/webp' }], 'drop')
    await panel.seen('c.webp')
    await panel.click('Send')
    await answered(panel)
    assert.equal(pictures().length, 3)
  })

  await test('other files and too many pictures are refused before anything is sent', async () => {
    const before = uploads()
    await give([{ name: 'page.png', type: 'image/png', text: '<script>alert(1)</script>' }])
    await panel.seen('“page.png” is not a PNG, JPEG or WebP picture.')
    await give(Array.from({ length: 5 }, (_, i) => ({ name: `${i}.png`, type: 'image/png' })))
    await panel.seen('One question can have at most 4 pictures.')
    assert.equal(uploads(), before)
  })

  await test('a picture over the limit is made smaller, and sending it can be stopped and tried again', async () => {
    await panel.click('New conversation')
    for (let i = 0; i < 4; i += 1) await panel.click(`Remove ${i}.png`)
    await give([{ name: 'large.png', type: 'image/png', width: 3000, height: 1500, noise: true }])
    await panel.seen('large.png')
    assert.equal(await panel.evaluate(() => document.querySelector('[aria-label^="Pictures your"] img').naturalWidth), 2560)
    await ask(panel, 'Tell me slowly', 'Your question about the picture')
    await panel.click('Stop')
    await panel.seen(/Stopped before/)
    await ask(panel, 'What is this?', 'Your question about the picture')
    await answered(panel)
    assert.equal(pictures().length, 1)
  })

  const ownImages = async () => {
    const user = await stack.client(stack.user.email, stack.user.password)
    const [{ id }] = (await user('GET', '/conversations?limit=1')).items
    return (await user('GET', `/conversations/${id}`)).messages.flatMap(({ details }) => details?.images ?? [])
  }
  const reopen = async (title) => {
    await panel.click('New conversation')
    await panel.click('Menu')
    await panel.click('Conversations')
    await panel.click(`${title}*`)
  }

  await test('pictures are not kept unless the user wants it', async () => {
    assert.ok((await ownImages()).every(({ is_kept }) => !is_kept))
    const stored = await browser.storage()
    assert.ok(!JSON.stringify(stored).includes('base64'), 'no picture stays in the storage of the extension')
    await reopen('Tell me slowly').catch(() => reopen('What is this?'))
    await panel.seen('large.png. The picture is not kept.')
  })

  await test('kept pictures are there after a restart, and can be deleted one by one and together', async () => {
    await panel.click('Menu')
    await panel.click('Settings')
    await panel.click('Keep pictures with conversations*')
    await until(async () => (await browser.storage()).session.auth.user.preferences.keep_images, 'the preference')
    await panel.click('Back to the conversation')
    await panel.click('New conversation')
    await give([{ name: 'kept-1.png', type: 'image/png' }, { name: 'kept-2.png', type: 'image/png' }])
    await panel.seen('kept-2.png')
    await ask(panel, 'Compare them', 'Your question about the pictures')
    await answered(panel)
    assert.deepEqual((await ownImages()).map(({ is_kept }) => is_kept), [true, true])

    const again = await restart()
    await again.page.goto(site.url)
    panel = await again.openPanel()
    await panel.click('Menu')
    await panel.click('Conversations')
    await panel.click('Compare them*')
    await panel.click('View kept-1.png')
    await panel.click('Delete this picture')
    await panel.seen('kept-1.png. The picture is not kept.')
    assert.deepEqual((await ownImages()).map(({ is_kept }) => is_kept), [false, true])
    await panel.click('Menu')
    await panel.click('Settings')
    await panel.click('Delete all kept pictures')
    await panel.click('Delete all')
    await until(async () => (await ownImages()).every(({ is_kept }) => !is_kept), 'all pictures to be deleted')
    browser = again
  })

  await test('an area drawn after the shortcut is sent at once, exactly as drawn, and answered on the page', async () => {
    const { page } = browser
    const before = count()
    await browser.useShortcut('capture-region')
    await until(async () => page.evaluate(() => document.documentElement.children.length > 2), 'the overlay')
    await drag(page, { x: 200, y: 100 }, { x: 500, y: 300 })
    const here = await pageOverlay(page)
    await until(async () => (await here.names()).includes('Copy the answer'), 'the answer on the page')
    assert.equal(count(), before + 1)
    const sent = Buffer.from(pictures()[0].split(',')[1], 'base64')
    // Width and height in the head of a PNG file.
    assert.deepEqual([sent.toString('latin1', 1, 4), sent.readUInt32BE(16), sent.readUInt32BE(20)], ['PNG', 300, 200])
    await here.click('Close')
  })

  await test('the whole page is captured and answered at once after its shortcut, with nothing to draw', async () => {
    const { page } = browser
    const before = count()
    const [width, height, ratio] = await page.evaluate(() => [visualViewport.width, visualViewport.height, devicePixelRatio])
    await browser.useShortcut('capture-page')
    const here = await pageOverlay(page)
    await until(async () => (await here.names()).includes('Copy the answer'), 'the answer on the page')
    assert.equal(count(), before + 1)
    const sent = Buffer.from(pictures()[0].split(',')[1], 'base64')
    const [sentWidth, sentHeight] = [sent.readUInt32BE(16), sent.readUInt32BE(20)]
    assert.equal(sent.toString('latin1', 1, 4), 'PNG')
    assert.ok(Math.abs(sentWidth - width * ratio) <= 1 && Math.abs(sentHeight - height * ratio) <= 1, JSON.stringify({ sentWidth, sentHeight, width, height, ratio }))
    await here.click('Close')
  })

  await test('a picture key closes the box that is open, so that one box is on the page and the keys reach it', async () => {
    const { page } = browser
    const here = await pageOverlay(page)
    const boxes = () => here.count('h2')
    await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('h1')))
    let sent = count()
    await browser.useShortcut('answer-selection')
    await until(async () => (await here.names()).includes('Copy the answer'), 'the answer to the text')
    // A part, drawn: content/answer.js is put into the page a second time for it.
    sent = count()
    await browser.useShortcut('capture-region')
    await until(async () => page.evaluate(() => document.documentElement.children.length > 2), 'the overlay')
    await drag(page, { x: 200, y: 100 }, { x: 500, y: 300 })
    await until(() => count() === sent + 1, 'the part to be sent')
    await until(async () => (await here.names()).includes('Copy the answer'), 'the answer to the part')
    assert.equal(await boxes(), 1, 'one box after the part')
    // The whole page, while that box is open.
    sent = count()
    await browser.useShortcut('capture-page')
    await until(() => count() === sent + 1, 'the page to be sent')
    await until(async () => (await here.names()).includes('Copy the answer'), 'the answer to the whole page')
    assert.equal(await boxes(), 1, 'one box after the whole page')
    // Alt+H reaches the box that is there.
    await page.keyboard.press('Alt+h')
    await until(async () => (await here.area('box')) === null, 'the box to hide')
    await page.keyboard.press('Alt+h')
    await until(async () => (await here.area('box')) !== null, 'the box to come back')
    await here.click('Close')
    await until(async () => (await boxes()) === 0, 'the box to go')
  })

  await test('a page that Chrome protects gives a reason instead of a picture', async () => {
    await browser.page.goto('chrome://version')
    await browser.useShortcut('capture-region')
    await panel.seen(/protected|has not given Party access/)
    assert.equal(await panel.has('Cancel'), false)
  })

  await test('a model without image input is never given a picture', async () => {
    const [model] = (await stack.admin('GET', '/models')).items ?? (await stack.admin('GET', '/models'))
    const before = count()
    await stack.admin('PATCH', `/models/${model.id}`, { supports_image_input: false })
    try {
      const user = await stack.client(stack.user.email, stack.user.password)
      const image = 'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC'
      await assert.rejects(user('POST', '/answer/image', { message: 'Hi', images: [{ data: image }] }), /: (4|5)\d\d /)
      assert.equal(count(), before)
      const config = await user('GET', '/assistant/config')
      assert.ok(!config.ready.includes('IMAGE') && config.ready.includes('GENERAL_TEXT'))
    } finally {
      await stack.admin('PATCH', `/models/${model.id}`, { supports_image_input: true })
    }
  })

  await test('no errors in the console', () => {
    const expected = /user gesture|Cannot access a chrome/
    assert.deepEqual([...panel.log, ...browser.workerLog].filter((line) => !expected.test(line)), [])
  })
}
