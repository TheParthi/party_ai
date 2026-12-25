// From installation to signing out: the toolbar, the side panel, a conversation, a restart of the browser.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { answered, ask, signIn } from '../browser.mjs'
import { pageOverlay, until } from '../targets.mjs'
import { unreadable } from '../../../../infrastructure/scripts/readable.mjs'

export default async function ({ test, stack, site, browser, restart }) {
  let panel
  const seenRequests = []
  const problems = []

  await test('the extension starts with the permissions it documents, every site included', async () => {
    const manifest = await browser.worker.evaluate(() => chrome.runtime.getManifest())
    assert.deepEqual(manifest.permissions, ['activeTab', 'contextMenus', 'scripting', 'sidePanel', 'storage'])
    assert.deepEqual(manifest.host_permissions, [`${stack.origin}/*`, '<all_urls>'])
    assert.deepEqual(manifest.content_scripts.map(({ js, all_frames }) => [js, all_frames]), [[['content/selection.js'], true]])
    assert.ok((await browser.worker.evaluate(() => chrome.permissions.getAll().then(({ origins }) => origins))).includes('<all_urls>'))
  })

  await test('the shortcuts are registered with Chrome', async () => {
    const commands = await browser.worker.evaluate(() => chrome.commands.getAll())
    const keys = Object.fromEntries(commands.map(({ name, shortcut }) => [name, shortcut]))
    assert.deepEqual(Object.keys(keys).filter((name) => !name.startsWith('_')).sort(), [
      'analyse-image', 'answer-selection', 'ask-selection', 'capture-page', 'capture-region', 'clear-conversation', 'debug-code', 'explain-selection', 'generate-code',
      'open-assistant', 'open-coding', 'rewrite-selection', 'stop-answer', 'summarize-selection', 'toggle-panel', 'translate-selection',
    ])
    // Chrome gives keys to four commands at most when an extension is installed. The others wait for the user.
    assert.deepEqual(Object.keys(keys).filter((name) => keys[name] && !name.startsWith('_')).sort(), ['ask-selection', 'capture-region', 'open-assistant', 'open-coding'])
    console.log(`        ${JSON.stringify(keys)}`)
  })

  await test('the toolbar button opens the popup, and the popup opens the side panel', async () => {
    panel = await browser.openPanel()
    await panel.seen('Sign in to Party')
    assert.deepEqual(await panel.evaluate(unreadable), [])
  })

  await test('a wrong password is refused', async () => {
    await panel.fill('Email', stack.user.email)
    await panel.fill('Password', 'not the password')
    await panel.click('Sign in')
    await panel.seen(/not correct|incorrect|wrong/i)
    panel.log.length = 0 // Chrome reports the 401 as an error
  })

  await test('the right password opens the assistant', async () => {
    await signIn(panel, stack.user)
    assert.ok(await panel.has('Ask'))
  })

  await test('answers under selected text work on a page right after installation, with nothing to turn on', async () => {
    assert.deepEqual(await panel.evaluate(unreadable), [])
    if (process.env.QA_SHOTS) writeFileSync(`${process.env.QA_SHOTS}/panel-start.png`, await panel.screenshot())
    const { page } = browser
    await page.goto(site.url)
    await page.locator('#p').selectText()
    await browser.useShortcut('answer-selection')
    const here = await pageOverlay(page)
    await until(async () => (await here.names()).includes('Copy the answer'), 'the answer on the page', 20_000)
    await here.click('Close')
  })

  await test('the user chooses the keys in the settings', async () => {
    const keys = async () => (await browser.storage()).local.keys
    await panel.click('Menu')
    await panel.click('Settings')
    await panel.seen('Shortcuts')
    assert.deepEqual(await panel.evaluate(unreadable), [])
    await panel.click('Change the keys for: Answer the selected question*')
    await panel.press('e', 'KeyE', 1)
    await panel.seen('has these keys already')
    if (process.env.QA_SHOTS) writeFileSync(`${process.env.QA_SHOTS}/panel-keys.png`, await panel.screenshot())
    await panel.press('k', 'KeyK', 3)
    await until(async () => (await keys())?.['answer-selection'] === 'Ctrl+Alt+K', 'the new keys to be saved')
    await panel.click('Reset all keys')
    await until(async () => JSON.stringify(await keys()) === '{}', 'the first keys to be back')
    await panel.click('Back to the conversation')
  })

  await test('an answer is streamed, formatted and highlighted', async () => {
    await ask(panel, 'Explain a closure to me')
    await answered(panel)
    const found = await panel.evaluate(() => ({
      heading: document.querySelector('main h2, main h3, main h4')?.textContent,
      rows: document.querySelectorAll('main table tbody tr').length,
      keywords: document.querySelectorAll('main pre .hljs-keyword').length,
      link: document.querySelector('main a')?.rel,
    }))
    assert.equal(found.heading, 'Closures')
    assert.equal(found.rows, 2)
    assert.ok(found.keywords > 1)
    assert.match(found.link, /noopener|noreferrer/)
  })

  await test('a running answer can be stopped, and what arrived stays', async () => {
    await ask(panel, 'Count slowly')
    await panel.seen('Sentence number 5.')
    await panel.click('Stop')
    await panel.seen('Stopped before the end')
    assert.ok(!(await panel.text()).includes('Sentence number 200.'))
  })

  await test('the last answer can be written again', async () => {
    await ask(panel, 'What is a tuple?')
    await answered(panel)
    const before = stack.provider.requests.length
    await panel.click('Write the answer again')
    await answered(panel)
    assert.equal(stack.provider.requests.length, before + 1)
  })

  await test('the model gets the earlier messages of the conversation', () => {
    const sent = JSON.stringify(stack.provider.requests.at(-1).messages)
    assert.ok(sent.includes('Explain a closure to me') && sent.includes('What is a tuple?'))
  })

  await test('a question without an answer says why and can be sent again', async () => {
    await ask(panel, 'fail please')
    await panel.seen('There is no answer yet')
    await panel.click('New conversation')
    panel.log.length = 0
  })

  await test('nothing secret is stored or sent by the extension', async () => {
    seenRequests.push(...panel.requests)
    const stored = JSON.stringify(await browser.storage())
    for (const secret of [stack.user.password, stack.password, stack.providerKey]) {
      assert.ok(!stored.includes(secret))
      assert.ok(!JSON.stringify(seenRequests.filter(({ url }) => !url.endsWith('/auth/login'))).includes(secret))
    }
    const hosts = new Set(seenRequests.map(({ url }) => new URL(url)).filter(({ protocol }) => protocol.startsWith('http')).map(({ origin }) => origin))
    assert.deepEqual([...hosts], [stack.origin])
  })

  await test('web pages cannot read the storage of the extension', async () => {
    const levels = await browser.worker.evaluate(async () => {
      const tab = (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]
      // Runs with the rights of a content script.
      const read = async () => {
        const attempt = (area) => chrome.storage[area].get().then(() => 'readable', () => 'refused')
        return [await attempt('local'), await attempt('session')]
      }
      return (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: read }))[0].result
    })
    assert.deepEqual(levels, ['refused', 'refused'])
  })

  await test('after a restart of the browser the user is still signed in and finds the conversation', async () => {
    problems.push(...panel.log, ...browser.workerLog)
    browser = await restart()
    panel = await browser.openPanel()
    await panel.seen('New conversation')
    await panel.click('Menu')
    await panel.click('Conversations')
    await panel.click('Explain a closure to me*')
    await panel.seen('Closures')
    await ask(panel, 'And one more thing')
    await answered(panel)
    assert.ok(JSON.stringify(stack.provider.requests.at(-1).messages).includes('Explain a closure to me'))
  })

  await test('signing out empties the storage and ends the session on the server', async () => {
    await panel.click('Menu')
    await panel.click('Sign out')
    await panel.seen('Sign in to Party')
    const { local, session } = await browser.storage()
    assert.equal(local.csrfToken, null)
    assert.deepEqual(session, {})
    assert.ok(!JSON.stringify([local, session]).includes(stack.user.email))
    const status = await panel.evaluate(
      (origin) =>
        fetch(`${origin}/api/v1/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'X-QA-Client': 'extension' } }).then((r) => r.status),
      stack.origin,
    )
    assert.ok([401, 403].includes(status), `refresh answered ${status}`)
    panel.log.pop()
  })

  await test('no errors in the console of the panel or the service worker', async () => {
    problems.push(...panel.log, ...browser.workerLog)
    assert.deepEqual(problems.filter((line) => !/status of 40[13]/.test(line)), [])
  })
}
