// Signing in, staying signed in, losing the server, closing to the notification area and signing out.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { PROFILE, pause, program, readSettings, until } from '../app.mjs'
import { answered, ask, go, openMenu, signIn, signInBar } from '../steps.mjs'
import { barShown, isShown, mainWindow, win32 } from '../win32.mjs'

export const settings = {}
const stored = () => execFileSync('cmdkey', ['/list'], { encoding: 'utf8' }).includes(`ai.quickassist.desktop.${PROFILE}/session`)
/** Asks the large window to close, as the button in its title bar does. */
const pressClose = async (app) => win32('close', { handle: (await mainWindow(app)).handle })
/** The exit code, or a word when the program does not end. */
const ended = ({ gone }) => Promise.race([gone, pause(5_000).then(() => 'still running')])

export default async function ({ test, stack, gate, app: first, restart, current }) {
  let app = first
  let { page } = app

  await test('the first start finds the server, then the bar takes over and the user signs in there', async () => {
    await page.getByText('This server answers.').waitFor()
    assert.equal(await isShown(app), true)
    assert.equal(await barShown(app), false)
    // The keys would be taken from whoever works at this computer.
    await page.getByRole('switch', { name: /Shortcuts in every program/ }).click()
    await page.getByRole('button', { name: 'Continue to sign in' }).click()
    await until(() => barShown(app), 'the bar')
    await until(async () => !(await isShown(app)), 'the large window to go')
    await signInBar(app.bar, stack.user)
    assert.equal(readSettings().shortcutsOn, false)
    assert.ok(stored(), 'the session is in Windows Credential Manager')
  })

  await test('the full window opens from the menu, signed in as well', async () => {
    await openMenu(app.bar)
    await app.bar.getByRole('tab', { name: 'Profile' }).click()
    await app.bar.getByRole('button', { name: /^Open the full window/ }).click()
    await until(() => isShown(app), 'the window')
    await page.getByRole('navigation', { name: 'Places' }).waitFor()
  })

  await test('no page can read a token, a key or the network', async () => {
    const auth = await app.invoke(page, 'session_auth')
    assert.match(auth.accessToken, /^session-\d+$/)
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage, cookie: document.cookie }))
    for (const secret of [...stack.serverSecrets, stack.user.password, 'eyJ']) assert.ok(!kept.includes(secret))
    app.expected = [/Content Security Policy|violates|Failed to fetch|Refused to connect|Connecting to/]
    assert.equal(await page.evaluate((url) => fetch(url).then(() => 'reached', () => 'blocked'), `${stack.origin}/api/v1/health`), 'blocked')
    for (const url of [`${gate.origin}/api/v1/auth/refresh`, `${gate.origin}/api/v1/auth/browser/finish`, `${gate.origin}/docs`, 'https://example.com/api/v1/x']) {
      const refused = await page.evaluate(
        (target) => window.__TAURI_INTERNALS__.invoke('http_request', { request: { id: '1', method: 'POST', url: target, token: null, headers: {}, body: null }, events: '__CHANNEL__:1' }).catch(String),
        url,
      )
      assert.equal(refused, 'This request is not allowed.')
    }
  })

  await test('settings are kept on disk, without anything secret', async () => {
    await go(page, 'Settings')
    await page.getByRole('switch', { name: /Start without a window/ }).click()
    await until(() => readSettings().startMinimized, 'the setting on disk')
    assert.deepEqual(Object.keys(readSettings()).sort(), ['answerCaptures', 'backendUrl', 'barPlace', 'barTheme', 'closeToTray', 'copySelection', 'microphone', 'opacity', 'shortcuts', 'shortcutsOn', 'startMinimized', 'welcomed'])
    await page.getByRole('switch', { name: /Start without a window/ }).click()
    await until(() => !readSettings().startMinimized, 'the setting on disk')
  })

  await test('starting with Windows is off, and only an entry of this program is added and removed', async () => {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'
    /** The answer of `reg`, or nothing when there is no such entry. */
    const reg = (action, place, ...more) => {
      try {
        return execFileSync('reg', [action, `${key}\\${place}`, '/v', `Party (${PROFILE})`, ...more], { encoding: 'utf8', stdio: 'pipe' })
      } catch {
        return ''
      }
    }
    const entry = () => reg('query', 'Run')
    assert.equal(entry(), '')
    const toggle = page.getByRole('switch', { name: /Start with Windows/ })
    try {
      await toggle.click()
      await until(() => entry().includes(basename(program)), 'the entry')
      await toggle.click()
      await until(() => entry() === '', 'the entry to go')
    } finally {
      // Whatever goes wrong here, this computer must not start the program at the next sign-in.
      reg('delete', 'Run', '/f')
      reg('delete', 'Explorer\\StartupApproved\\Run', '/f')
    }
  })

  await test('the window opens again where it was, as large as it was', async () => {
    const { handle } = await mainWindow(app)
    const place = { x: 140, y: 90, width: 900, height: 700 }
    await win32('move', { handle, ...place })
    await app.invoke(page, 'settings_change', { change: { closeToTray: false } })
    await pressClose(app)
    assert.equal(await ended(app), 0)
    app = await restart()
    page = app.page
    const { x, y, width, height } = await until(() => mainWindow(app), 'the window')
    // Windows counts an invisible border differently before and after, by a few pixels.
    for (const [now, before] of [[x, 140], [y, 90], [width, 900], [height, 700]]) assert.ok(Math.abs(now - before) <= 16, `${now} instead of ${before}`)
    await app.invoke(page, 'settings_change', { change: { closeToTray: null } })
  })

  await test('after a restart the user is still signed in, and the conversation is there', async () => {
    await go(page, 'Assistant')
    await ask(page, 'Remember the number 41')
    await answered(page)
    app = await restart()
    page = app.page
    await page.getByRole('navigation', { name: 'Places' }).waitFor()
    await page.getByRole('region', { name: 'Recent conversations' }).getByRole('button', { name: /Remember the number 41/ }).click()
    await page.getByText('You asked: Remember the number 41').waitFor()
  })

  await test('a lost connection is said, nothing typed is lost, and it comes back by itself', async () => {
    gate.shut()
    await page.getByRole('textbox').fill('half a question')
    await go(page, 'Conversations')
    await go(page, 'Usage')
    await page.getByText('Your server does not answer.').waitFor()
    gate.open()
    await page.getByText('Connected', { exact: true }).waitFor({ timeout: 20_000 })
    await page.getByText('Your server does not answer.').waitFor({ state: 'detached' })
    await go(page, 'Assistant')
    assert.equal(await page.getByRole('textbox').inputValue(), 'half a question')
    await page.getByRole('textbox').fill('')
  })

  await test('closing asks once, then keeps running without it, and a second start shows the bar', async () => {
    await pressClose(app)
    await page.getByRole('button', { name: 'Keep it running' }).click()
    await until(async () => !(await isShown(app)), 'the window to hide')
    assert.equal(readSettings().closeToTray, true)
    assert.equal(app.child.exitCode, null)
    const second = spawn(program, [], { env: { ...process.env, QUICKASSIST_PROFILE: PROFILE }, stdio: 'ignore' })
    await until(() => second.exitCode === 0, 'the second start to hand over')
    await until(() => barShown(app), 'the bar')
    // Now it hides without asking.
    await app.invoke(app.bar, 'panel_expand', { conversation: null })
    await until(() => isShown(app), 'the window')
    await pressClose(app)
    await until(async () => !(await isShown(app)), 'the window to hide')
  })

  await test('it can start without a window', async () => {
    await app.invoke(page, 'settings_change', { change: { startMinimized: true } })
    app = await restart({ alone: true })
    page = app.page
    await app.bar.getByText('Waiting for input').waitFor()
    await pause(300)
    assert.equal(await isShown(app), false)
    assert.equal(await barShown(app), false)
    await app.invoke(page, 'settings_change', { change: { startMinimized: false, closeToTray: false } })
    app = await restart({ alone: true })
    page = app.page
    await until(() => barShown(app), 'the bar')
    assert.equal(await isShown(app), false, 'the bar is enough')
    await app.invoke(app.bar, 'panel_expand', { conversation: null })
  })

  await test('a session ended by an administrator leads to signing in, with the question still there', async () => {
    await page.getByRole('textbox').fill('unsent')
    const { items } = await stack.admin('GET', `/users?search=${encodeURIComponent(stack.user.email)}`)
    await stack.admin('POST', `/users/${items[0].id}/revoke-sessions`)
    await go(page, 'Usage')
    await page.getByText('Your session ended.').waitFor()
    await signIn(page, stack.user)
    await go(page, 'Assistant')
    assert.equal(await page.getByRole('textbox').inputValue(), 'unsent')
  })

  await test('signing out removes the session from this computer', async () => {
    await go(page, 'Settings')
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.getByRole('heading', { name: 'Sign in to Party' }).waitFor()
    assert.ok(!stored())
  })

  await test('with "Quit" chosen, closing ends the program', async () => {
    await pressClose(current())
    assert.equal(await ended(current()), 0)
    assert.ok(existsSync(program))
    app = await restart()
  })
}
