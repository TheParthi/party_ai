// The bar as a person uses it: signing in, the menu, a picture, a conversation that is listened to, its place, and the end.
//
// As in 4-shortcuts.mjs no key is pressed, and a recording takes the place of the speaker and the microphone.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unreadable } from '../../../../infrastructure/scripts/readable.mjs'
import { pause, readSettings, until } from '../app.mjs'
import { answered, openMenu, signInBar } from '../steps.mjs'
import { barShown, isShown, mainWindow, quickPanel, win32 } from '../win32.mjs'

const NUMBER = { capture: 7, hide: 10, listen: 14, pause: 15, send: 16, result: 17, move_down: 21, area: 26 }
const far = (key) => ({ keys: `Ctrl+Alt+Shift+F${key}`, enabled: true })
const none = { keys: null, enabled: false }
export const settings = {
  welcomed: true,
  shortcutsOn: true,
  shortcuts: { answer: none, explain: none, summarize: none, rewrite: none, translate: none, open: none, cancel: none, capture: far(13), hide: far(14), listen: far(15), send: far(16), result: far(17), clear: none, move_down: far(18), area: far(19), ...Object.fromEntries(['move_left', 'move_right', 'move_up', 'scroll_up', 'scroll_down', 'previous', 'next'].map((action) => [action, none])) },
}

export default async function ({ test, stack, restart }) {
  // An account of its own: the numbers of the plan are checked from the start, whatever other files have used.
  const user = { email: 'meera@example.com', full_name: 'Meera Iyer', password: `Meera-${stack.password}` }
  await stack.admin('POST', '/users', user)
  const folder = mkdtempSync(join(tmpdir(), 'quickassist-bar-'))
  const sound = join(folder, 'meeting.wav')
  const script = fileURLToPath(new URL('../../../../infrastructure/scripts/speak.ps1', import.meta.url))
  if (stack.canListen) assert.equal(spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, sound]).status, 0)
  let app = await restart({ sound: stack.canListen ? sound : '', alone: true })
  let { bar } = app
  const button = (name) => bar.getByRole('button', { name })
  const press = async (action) => assert.equal(await win32('shortcut', { process: app.child.pid, number: NUMBER[action] }), true)
  const state = (words) => bar.getByRole('group', { name: 'Party' }).getByText(words, { exact: true }).waitFor({ timeout: 10_000 })
  /** win32.ps1 does not know about scaling, so its numbers are those of the page. The window must be exactly as large as what is drawn, or it would cover the screen around it. */
  const fits = () =>
    until(async () => {
      const { width, height } = await quickPanel(app)
      const drawn = await bar.evaluate(() => {
        const box = document.querySelector('.fit').getBoundingClientRect()
        return [Math.ceil(box.width), Math.ceil(box.height)]
      })
      return Math.abs(width - drawn[0]) <= 1 && Math.abs(height - drawn[1]) <= 1
    }, 'the window to fit')

  try {
    await test('only the bar opens, and somebody signs in there', async () => {
      await until(() => barShown(app), 'the bar')
      assert.equal(await isShown(app), false)
      await fits()
      await pause(1000)
      const { handle } = await mainWindow(app)
      assert.equal((await win32('active', { handle })).handle, 0, 'the keyboard stays with the program the user works in')
      const website = bar.getByRole('link', { name: 'Make a free one on the website' })
      assert.equal(await website.getAttribute('href'), `${stack.website}/signup`)
      await signInBar(bar, user)
      await fits()
      assert.equal((await quickPanel(app)).topmost, true)
    })

    await test('it stands at the middle of the upper edge, and grows there', async () => {
      const middle = async () => {
        const { x, y, width } = await quickPanel(app)
        return [x + width / 2, y]
      }
      const [x, y] = await middle()
      const screen = await bar.evaluate(() => screen.availLeft + screen.availWidth / 2)
      assert.ok(Math.abs(x - screen) <= 2, `${x} is not the middle, ${screen}`)
      await openMenu(bar)
      await fits()
      const [nextX, nextY] = await middle()
      assert.ok(Math.abs(nextX - x) <= 1 && nextY === y, 'the menu opened in its place')
    })

    await test('a resume tells answers what the field of the user is', async () => {
      const account = await stack.client(user.email, user.password)
      await bar.getByRole('tab', { name: 'Settings' }).click()
      await button(/^Your resume/).click()
      const text = 'Asha Rao, asha@example.com. Backend developer with three years of Java and Spring Boot. Built a payments service.'
      await bar.locator('input[type=file]').setInputFiles({ name: 'resume.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
      await button('Upload another resume').waitFor()
      await fits()
      assert.equal(await bar.getByRole('textbox', { name: 'Your field' }).inputValue(), 'Backend development with Java')
      const read = JSON.stringify(stack.provider.requests.at(-1))
      assert.ok(read.includes('Spring Boot') && !read.includes('asha@example.com'), 'contact details stay on the server')
      await account('POST', '/answer/text', { message: 'What are the ACID properties?' })
      assert.match(JSON.stringify(stack.provider.requests.at(-1)), /Field: Backend development with Java/)
      await button('Clear both fields').click()
      await button('Upload your resume').waitFor()
      const saved = async () => (await account('GET', '/auth/me')).preferences
      await until(async () => (await saved()).field + (await saved()).background === '', 'both to be removed on the server')
      await button('Back').click()
      await bar.getByRole('tab', { name: 'Home' }).click()
    })

    await test('the menu shows what is set up, and settings are kept', async () => {
      // The step before read a resume and asked one question. Only the question counts as an answer of the plan.
      await bar.getByText('19 text answers, 5 image answers, 15 minutes of listening left').waitFor()
      await button('See plan').click()
      await bar.getByRole('meter', { name: 'Windows app, text answers' }).waitFor()
      await bar.getByText('2 requests this month').waitFor()
      assert.deepEqual(await bar.evaluate(unreadable), [])
      await bar.getByRole('tab', { name: 'Settings' }).click()
      await fits()
      await bar.getByText('Light', { exact: true }).click()
      await until(() => readSettings().barTheme === 'LIGHT', 'the theme on disk')
      assert.deepEqual(await bar.evaluate(unreadable), [])
      await bar.getByText('Dark', { exact: true }).click()
      await until(() => readSettings().barTheme === 'DARK', 'the theme on disk')
      await bar.getByRole('slider', { name: 'Chat opacity' }).fill('80')
      await until(() => readSettings().opacity === 80, 'the opacity on disk')
      assert.deepEqual(await bar.evaluate(unreadable), [], 'the bar at its most see-through')
      await bar.getByRole('textbox', { name: 'Additional prompt' }).fill('Use short words.')
      const account = await stack.client(user.email, user.password)
      await until(async () => (await account('GET', '/auth/me')).preferences.custom_instructions === 'Use short words.', 'the wish to be saved')
      await bar.keyboard.press('Escape')
      await state('Waiting for input')
    })

    await test('a picture waits in the bar, and the shortcut sends it with what the user wished', async () => {
      await openMenu(bar)
      await button(/^Send to AI/).click()
      await bar.getByRole('tab', { name: 'Image' }).click()
      await bar.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../../src-tauri/icons/128x128.png', import.meta.url)))
      await button(/^Remove/).waitFor()
      await button('Close').click()
      await state('Picture ready')
      await fits()
      const before = stack.provider.requests.length
      await pause(300)
      assert.equal(stack.provider.requests.length, before, 'nothing is sent by itself')
      await press('send')
      await answered(bar)
      const { messages } = stack.provider.requests.at(-1)
      assert.ok(messages.at(-1).content.some((part) => part.type === 'image_url'))
      assert.match(JSON.stringify(messages), /Use short words\./)
      await button('Close').click()
    })

    await test('one press takes the whole screen, and nothing has to be chosen', async () => {
      const before = stack.provider.requests.length
      const pages = app.context.pages().length
      await press('capture')
      if (process.env.QA_HIDDEN_DESKTOP) {
        // Windows gives no picture of a hidden desktop. That it was asked for one shows that the press was enough.
        await bar.getByText('Windows did not allow a picture of the screen.').waitFor()
        assert.equal(stack.provider.requests.length, before)
      } else {
        await answered(bar)
        assert.equal(stack.provider.requests.length, before + 1)
      }
      assert.equal(await barShown(app), true)
      assert.equal(app.context.pages().length, pages, 'no layer was opened')
      await button('Close').click()
    })

    await test('the shortcut for a part opens the layer, and Escape gives the bar back', async () => {
      await press('area')
      const layer = await app.windowNamed('capture-0')
      await until(async () => !(await barShown(app)), 'the bar to be out of the way')
      await pause(300)
      await layer.keyboard.press('Escape')
      await until(() => barShown(app), 'the bar')
      await state('Waiting for input')
    })

    await test('letting go of the mouse is enough, and nothing has to be confirmed', async () => {
      const before = stack.provider.requests.length
      await press('area')
      const layer = await app.windowNamed('capture-0')
      await until(async () => !(await barShown(app)), 'the bar to be out of the way')
      await pause(300)
      await layer.mouse.move(100, 120)
      await layer.mouse.down()
      await layer.mouse.move(500, 320, { steps: 5 })
      await pause(200)
      assert.equal(await barShown(app), false, 'nothing is taken while the mouse is held')
      await layer.mouse.up()
      await until(() => barShown(app), 'the bar')
      if (process.env.QA_HIDDEN_DESKTOP) {
        // Windows gives no picture of a hidden desktop. That it was asked for one shows that letting go was enough.
        await bar.getByText('Windows did not allow a picture of the screen.').waitFor()
        assert.equal(stack.provider.requests.length, before)
      } else {
        await answered(bar)
        assert.equal(stack.provider.requests.length, before + 1)
      }
      await press('result')
      await bar.locator('.card').waitFor({ state: 'detached' })
      await fits()
      await press('result')
      await bar.locator('.card').waitFor()
      await button('Close').click()
    })

    if (stack.canListen) {
      await test('listening asks first, then the same keys start it', async () => {
        await press('listen')
        await bar.getByRole('heading', { name: 'Do the others know?' }).waitFor()
        await fits()
        assert.doesNotMatch((await quickPanel(app)).title, /Listening/)
        await press('listen')
        await state('Listening')
        assert.match((await quickPanel(app)).title, /^Listening/)
      })

      await test('an answer is suggested to a question by itself', async () => {
        await bar.getByRole('log').getByText('database migration is almost finished').waitFor({ timeout: 30_000 })
        await button('Suggest another answer').waitFor({ timeout: 30_000 })
        assert.match(JSON.stringify(stack.provider.requests.at(-1).messages), /difference between a process and a thread/)
      })

      await test('hiding leaves a sign that it listens, and everything comes back', async () => {
        await press('hide')
        await bar.getByRole('log').waitFor({ state: 'detached' })
        await state('Listening')
        assert.equal(await barShown(app), true)
        await fits()
        await press('hide')
        await bar.getByRole('log').getByText('database migration is almost finished').waitFor()
        await press('listen')
        await state('Waiting for input')
        assert.doesNotMatch((await quickPanel(app)).title, /Listening/)
        await button('Close').click()
      })
    }

    await test('a plan that is used up says so, and leads to the prices', async () => {
      const free = (await stack.admin('GET', '/plans')).find(({ product, is_free }) => product === 'DESKTOP' && is_free)
      const change = (text_limit) =>
        stack.admin('PUT', `/plans/${free.id}`, { name: free.name, description: free.description, is_public: true, period_days: free.period_days, text_limit, image_limit: free.image_limit, audio_minutes: free.audio_minutes })
      const answer = async (question) => {
        await bar.getByRole('textbox').fill(question)
        await bar.keyboard.press('Enter')
      }
      await openMenu(bar)
      await button(/^Send to AI/).click()
      // The one before has a picture, and its questions count as such.
      await button('New conversation').click()
      await bar.getByRole('tab', { name: 'Text' }).click()
      await answer('What is a mutex?')
      await answered(bar)
      const account = await stack.client(user.email, user.password)
      const { items } = await stack.admin('GET', `/users?search=${user.email}`)
      const { access } = await stack.admin('GET', `/users/${items[0].id}/access`)
      const { used } = access.find(({ product }) => product === 'DESKTOP').allowances.find(({ kind }) => kind === 'TEXT')
      assert.ok(used >= 1, 'the answer was counted')
      await change(used)
      const before = stack.provider.requests.length
      await answer('And a semaphore?')
      await bar.getByText(new RegExp(`You have used all ${used} answers to text of your plan`)).waitFor()
      assert.equal(stack.provider.requests.length, before, 'no provider was asked')
      const { website_url } = await account('GET', '/assistant/config')
      assert.equal(await bar.getByRole('link', { name: 'See plans' }).getAttribute('href'), `${website_url}/pricing`)
      await fits()
      await button('Close').click()
      await openMenu(bar)
      await bar.getByText('Text answers used up').waitFor()
      await bar.keyboard.press('Escape')
      await change(free.text_limit)
      await openMenu(bar)
      await button(/^Send to AI/).click()
      await answer('And a semaphore?')
      await answered(bar)
      await button('Close').click()
      await until(async () => !(await button('Close').isVisible()), 'the card to go')
      await fits()
    })

    await test('a shortcut moves the bar, and it stays on the screen', async () => {
      const { x, y } = await quickPanel(app)
      await press('move_down')
      await until(async () => (await quickPanel(app)).y > y + 20, 'the bar to move down')
      assert.ok(Math.abs((await quickPanel(app)).x - x) <= 1)
      const height = await bar.evaluate(() => screen.availTop + screen.availHeight)
      for (let step = 0; step < 40; step += 1) await press('move_down')
      await pause(300)
      const low = await quickPanel(app)
      assert.ok(low.y + low.height <= height + 1, `${low.y + low.height} is below ${height}`)
      await app.invoke(bar, 'panel_home')
      await until(async () => (await quickPanel(app)).y === y, 'it to go back')
    })

    await test('its place is kept, and it can go back to the top', async () => {
      const { handle, width, height, y: top } = await quickPanel(app)
      await win32('move', { handle, x: 300, y: 200, width, height })
      await pause(200)
      await press('hide')
      await until(() => readSettings().barPlace, 'the place on disk')
      app = await restart({ alone: true })
      ;({ bar } = app)
      await state('Waiting for input')
      await until(() => barShown(app), 'the bar')
      const now = await quickPanel(app)
      assert.ok(Math.abs(now.x + now.width / 2 - (300 + width / 2)) <= 2 && Math.abs(now.y - 200) <= 2, JSON.stringify(now))
      await openMenu(bar)
      await bar.getByRole('tab', { name: 'Settings' }).click()
      await button(/^More settings/).click()
      await button('Back to the top').click()
      await until(async () => (await quickPanel(app)).y === top, 'it to go back')
      await until(() => readSettings().barPlace === null, 'the place on disk')
    })

    await test('the button for ending ends the program', async () => {
      await button('Quit Party').click().catch(() => undefined)
      assert.equal(await Promise.race([app.gone, pause(5_000).then(() => 'still running')]), 0)
      app = await restart({ alone: true })
    })
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
