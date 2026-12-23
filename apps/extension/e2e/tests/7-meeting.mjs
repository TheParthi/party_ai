// Listening to a real tab, with the real speech model. The voice is the one that comes with Windows, and nothing is played aloud.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { signIn } from '../browser.mjs'
import { until } from '../targets.mjs'

// Chrome's permission dialogs cannot be pressed by a test, so this copy of the extension starts with `tabCapture`. The
// microphone is Chrome's own artificial one. Muting would also silence what a tab capture hears; without an output nobody hears it.
export const sites = true
export const options = { ignoreDefaultArgs: ['--mute-audio'], args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }

const between = (text, from, to) => text.slice(text.indexOf(from), to ? text.indexOf(to) : undefined)

export default async function ({ test, stack, site, browser, restart }) {
  const { page } = browser
  if (!stack.canListen || !site.speech) {
    console.log('  LEFT OUT  needs the speech model (npm run speech:install) and Windows for the voice')
    return
  }
  let panel
  let next
  const badge = () => browser.worker.evaluate(() => chrome.action.getBadgeText({}))

  await test('the popup leads to the meeting page, which starts nothing by itself', async () => {
    panel = await browser.openPanel()
    await signIn(panel, stack.user)
    await page.goto(site.meeting)
    const popup = await browser.openPopup()
    await until(() => popup.has('Listen to this meeting'), 'the entry in the popup')
    await popup.click('Listen to this meeting')
    await panel.seen('Do the others know?')
    await panel.seen('Weekly planning')
    assert.equal(await panel.canPress('Start listening'), false)
    assert.equal(await badge(), '')
  })

  await test('it listens to the tab, and shows that it does', async () => {
    await panel.click('Only the meeting*')
    await panel.click('Everyone I will hear knows and agrees')
    await panel.click('Start listening')
    await panel.seen('Listening')
    await until(async () => (await badge()) === 'ON', 'the badge')
  })

  await test('speech in the tab becomes text and questions while it goes on', async () => {
    const before = stack.provider.requests.length
    await page.getByRole('button').click()
    await panel.seen('database migration is almost finished', 30_000)
    await panel.seen('difference between a process and a thread', 30_000)
    await until(() => panel.canPress('Suggest an answer'), 'the question')
    const began = await page.evaluate(() => window.began)
    // In the recording this question ends after about 13.5 seconds. The exact numbers come from the benchmark of the backend.
    console.log(`        question on screen ${((Date.now() - began) / 1000).toFixed(1)} s after the voice began`)
    assert.equal(stack.provider.requests.length, before, 'nothing goes to the provider by itself')
  })

  await test('a suggestion uses the talk before the question', async () => {
    await panel.click('Suggest an answer')
    await until(() => panel.has('Suggest another answer'), 'the suggestion')
    const asked = JSON.stringify(stack.provider.requests.at(-1).messages)
    assert.match(asked, /difference between a process and a thread/)
    assert.match(asked, /Others: .*migration/)
    assert.equal((await stack.lastUsage()).category, 'MEETING')
  })

  await test('while it is paused nothing is heard', async () => {
    await panel.seen('part of your project', 30_000)
    await panel.click('Pause')
    await panel.seen('Paused')
    const text = await panel.text()
    await page.evaluate(() => Object.assign(document.querySelector('audio'), { currentTime: 0 }).play())
    await page.waitForTimeout(5_000)
    assert.equal(between(await panel.text(), 'What was said'), between(text, 'What was said'))
    await panel.click('Go on')
    await panel.seen('Listening')
  })

  await test('it goes on while the user looks at another tab, and closing its tab ends it with the panel', async () => {
    const lines = async () => between(await panel.text(), 'What was said').length
    await page.evaluate(() => Object.assign(document.querySelector('audio'), { currentTime: 0 }).play())
    next = await browser.context.newPage()
    await next.goto(site.meeting)
    await until(async () => (await panel.evaluate(() => document.visibilityState)) === 'hidden', 'the panel to be out of sight')
    const before = await lines()
    await until(async () => (await lines()) > before + 20, 'more text from the tab in the background', 30_000)
    assert.equal(await badge(), 'ON')
    assert.deepEqual(panel.log, [])
    await page.close()
    await panel.closed()
    await until(async () => (await badge()) === '', 'the badge to go')
  })

  await test('the microphone is asked for on a page of its own, because Chrome cannot ask in a side panel', async () => {
    const popup = await browser.openPopup(next)
    await until(() => popup.has('Listen to this meeting'), 'the entry in the popup')
    await popup.click('Listen to this meeting')
    panel = await browser.panel()
    await panel.click('Everyone I will hear knows and agrees')
    await panel.click('Only my microphone*')
    const asks = browser.context.waitForEvent('page')
    await panel.click('Start listening')
    const asking = await asks
    await asking.getByRole('button', { name: 'Allow the microphone' }).waitFor()
    await panel.seen('may not use the microphone yet')
    assert.equal(await badge(), '')
    assert.deepEqual([...panel.log, ...browser.workerLog], [])
  })

  await test('microphone and tab together, until Stop', async () => {
    const { id } = browser
    browser = await restart((profile) => {
      // What Chrome writes down when the user presses Allow.
      const file = join(profile, 'Default', 'Preferences')
      const preferences = JSON.parse(readFileSync(file, 'utf8'))
      const { exceptions } = ((preferences.profile ??= {}).content_settings ??= { exceptions: {} })
      exceptions.media_stream_mic = { [`chrome-extension://${id}/,*`]: { setting: 1 } }
      writeFileSync(file, JSON.stringify(preferences))
    })
    await browser.page.goto(site.meeting)
    const popup = await browser.openPopup()
    await until(() => popup.has('Listen to this meeting'), 'the entry in the popup')
    await popup.click('Listen to this meeting')
    panel = await browser.panel()
    await panel.click('The meeting and my microphone*')
    await panel.click('Everyone I will hear knows and agrees')
    await panel.click('Start listening')
    await until(async () => (await badge()) === 'ON', 'the badge').catch(async (error) => {
      throw new Error(`${error.message}\n${await panel.text()}\n${panel.log.join('\n')}`)
    })
    await browser.page.getByRole('button').click()
    await panel.seen('Others', 30_000)
    await panel.click('Stop listening')
    await until(async () => (await badge()) === '', 'the badge to go')
  })

  await test('no errors in the consoles', () => assert.deepEqual([...panel.log, ...browser.workerLog], []))
}
