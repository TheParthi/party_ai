// Shortcuts and the bar, with text that is selected in another program.
//
// Nothing here presses a key: Windows' message about a shortcut is sent in its place, because keys would reach whatever the
// user is working in. The combinations registered are ones that no keyboard has.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pause, readSettings, sourceFile, takesRecording, until } from '../app.mjs'
import { answered, go, signIn } from '../steps.mjs'
import { isShown, quickPanel, win32, windowsOf } from '../win32.mjs'

/** In the order of `ACTIONS` in shortcuts.rs. */
const ACTIONS = ['answer', 'explain', 'summarize', 'rewrite', 'translate', 'solve', 'debug', 'capture', 'analyse', 'open', 'hide', 'restore', 'cancel', 'clear', 'listen', 'pause', 'send', 'result', 'move_left', 'move_right', 'move_up', 'move_down', 'scroll_up', 'scroll_down', 'previous', 'next', 'area']
const shortcuts = Object.fromEntries(ACTIONS.map((action, at) => [action, { keys: at < 12 ? `Ctrl+Alt+Shift+F${13 + at}` : null, enabled: true }]))
export const settings = { welcomed: true, startMinimized: true, shortcutsOn: true, shortcuts }

export default async function ({ test, stack, app: first, restart }) {
  if (!takesRecording) return test('shortcuts', () => test.leaveOut('Only a debug build takes a stand-in for the program in front.'))
  let app = first
  let { page } = app
  const panel = () => app.windowNamed('panel')
  const press = async (action) => assert.equal(await win32('shortcut', { process: app.child.pid, number: ACTIONS.indexOf(action) }), true)
  const panelShown = async () => (await quickPanel(app))?.visible === true
  const last = () => stack.lastUsage()

  const folder = mkdtempSync(join(tmpdir(), 'quickassist-source-'))
  const file = join(folder, 'show.json')
  const source = spawn('powershell', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('../source.ps1', import.meta.url)), file], { stdio: 'ignore' })
  let shown = 0
  const select = async (kind, text, chosen = text) => {
    shown += 1
    writeFileSync(file, JSON.stringify({ id: shown, kind, text, from: text.indexOf(chosen), length: chosen.length }))
    await until(async () => (await windowsOf(source.pid)).some(({ title }) => title === `Exam paper ${shown}`), 'the other program', 15_000)
    writeFileSync(sourceFile, `Exam paper ${shown}`)
    await pause(100)
  }

  try {
    await test('sign in, with the bar ready but not on screen', async () => {
      await signIn(page, stack.user)
      await panel()
      assert.equal(await panelShown(), false)
    })

    await test('a selected exam question is answered beside the program, which keeps the keyboard', async () => {
      await select('text', 'Unit 3. Define a deadlock. (2 marks) Next question.', 'Define a deadlock. (2 marks)')
      const before = stack.provider.requests.length
      const began = Date.now()
      await press('answer')
      await until(panelShown, 'the panel')
      console.log(`        ${Date.now() - began} ms from the shortcut to the panel`)
      if (process.env.QA_ON_SCREEN) assert.match((await win32('foreground')).title, /^Exam paper/, 'the keyboard stays there')
      const window = await panel()
      await answered(window)
      await window.getByRole('button', { name: 'Answered as: Two marks' }).waitFor()
      assert.equal(stack.provider.requests.length, before + 1, 'the form was enough, no model was asked for it')
      const sent = JSON.stringify(stack.provider.requests.at(-1).messages)
      assert.match(sent, /Define a deadlock\. \(2 marks\)/)
      assert.doesNotMatch(sent, /Next question/)
      assert.match(sent, /two marks/)
      const { task_type, category, status } = await last()
      assert.deepEqual([task_type, category, status], ['GENERAL_TEXT', 'ANSWER', 'SUCCESS'])
      assert.equal((await quickPanel(app)).topmost, true, 'it stays in front, as a bar does')
    })

    await test('the main window lists it at once, under the question itself', () =>
      page.getByRole('region', { name: 'Recent conversations' }).getByRole('button', { name: /^Define a deadlock/ }).waitFor())

    await test('it can be answered as something else', async () => {
      const window = await panel()
      await window.getByRole('button', { name: 'Answered as: Two marks' }).click()
      await window.getByRole('menuitemradio', { name: 'Ten marks' }).click()
      await window.getByRole('button', { name: 'Answered as: Ten marks' }).waitFor()
      await answered(window)
      assert.match(JSON.stringify(stack.provider.requests.at(-1).messages), /ten marks/)
    })

    await (await stack.client(stack.user.email, stack.user.password))('PATCH', '/auth/me', { preferences: { programming_language: 'Java' } })
    await test('a problem in a rich text box becomes a program, in another language when asked', async () => {
      await select('rich', 'Write a function that doubles a number.')
      await press('answer')
      const window = await panel()
      await window.getByRole('button', { name: 'Programming language: Java', exact: true }).waitFor({ timeout: 20_000 })
      assert.deepEqual([(await last()).task_type, (await last()).language], ['CODING', 'Java'])
      await window.getByRole('button', { name: 'Programming language: Java', exact: true }).click()
      await window.getByRole('menuitemradio', { name: 'Python' }).click()
      await window.getByText('def twice').waitFor()
      await answered(window)
    })

    await test('the same keys hide it and bring it back as it was', async () => {
      const window = await panel()
      await press('hide')
      await until(async () => !(await panelShown()), 'the bar to hide')
      await press('hide')
      await until(panelShown, 'the bar')
      await window.getByText('def twice').waitFor()
      await press('hide')
      await until(async () => !(await panelShown()), 'the bar to hide')
      await press('restore')
      await until(panelShown, 'the bar')
    })

    await test('hiding does not disturb an answer that is being written', async () => {
      const window = await panel()
      const before = stack.provider.requests.length
      await select('text', 'Explain this slowly')
      await press('explain')
      await window.getByText('Sentence number 2.').waitFor()
      await press('hide')
      await until(async () => !(await panelShown()), 'the bar to hide')
      await until(async () => (await window.evaluate(() => document.body.innerText)).includes('Sentence number 5.'), 'the answer to go on', 15_000)
      await press('hide')
      await until(panelShown, 'the bar')
      assert.equal(stack.provider.requests.length, before + 1, 'it was asked once')
      await press('cancel')
      await window.getByText('Stopped before the end', { exact: true }).waitFor()
    })

    await test('the conversation opens in the full window', async () => {
      const window = await panel()
      await window.getByRole('button', { name: 'Open in the full window' }).click()
      await page.getByRole('main').getByText('Sentence number 2.').waitFor()
      await window.getByText('Waiting for input').waitFor()
      assert.equal(await isShown(app), true)
    })

    await test('nothing selected, and a password, are said and never sent', async () => {
      const before = stack.provider.requests.length
      const window = await panel()
      await select('password', 'hunter2')
      await press('explain')
      await window.getByText('This is a password field. Party never reads those.').waitFor()
      await select('button', 'Press me', '')
      await press('explain')
      await window.getByText('No selected text was found.').waitFor()
      assert.equal(stack.provider.requests.length, before)
    })

    await test('the cancel shortcut stops an answer, and a new conversation is empty', async () => {
      const window = await panel()
      await select('text', 'Explain this slowly')
      await press('explain')
      await window.getByText('Sentence number 2.').waitFor()
      await press('cancel')
      await window.getByText('Stopped before the end', { exact: true }).waitFor()
      await press('clear')
      await window.getByText('Stopped before the end', { exact: true }).waitFor({ state: 'detached' })
    })

    await test('each window may ask only for what it needs', async () => {
      const window = await panel()
      await assert.rejects(app.invoke(window, 'close_main', {}), /not allowed/)
      for (const command of ['quit_app', 'panel_state', 'panel_expand']) await assert.rejects(app.invoke(page, command, {}), /not allowed/, command)
    })

    await test('keys that another program has are refused by Windows, and the user is told', async () => {
      await go(page, 'Shortcuts')
      await page.getByRole('switch', { name: 'Use these shortcuts' }).click()
      await until(() => win32('grab', { modifiers: 7, key: 0x7c }), 'the keys to be given back after switching off')
      await page.getByRole('switch', { name: 'Use these shortcuts' }).click()
      await page.getByText('Another program already uses these keys. Choose others.').waitFor()
      await win32('release')
      await page.getByRole('switch', { name: 'Use these shortcuts' }).click()
      await page.getByRole('switch', { name: 'Use these shortcuts' }).click()
      await page.getByText('Another program already uses these keys. Choose others.').waitFor({ state: 'detached' })
    })

    await test('trying only shows a tick', async () => {
      await page.getByRole('button', { name: 'Try the shortcuts' }).click()
      const before = stack.provider.requests.length
      await press('answer')
      await page.getByText('Works').waitFor()
      assert.equal(stack.provider.requests.length, before)
      await page.getByRole('button', { name: 'Stop trying' }).click()
    })

    await test('a change is kept after a restart', async () => {
      await page.getByRole('switch', { name: 'Summarize the selected text' }).click()
      await until(() => readSettings().shortcuts.summarize?.enabled === false, 'the setting on disk')
      app = await restart()
      page = app.page
      await go(page, 'Shortcuts')
      await page.getByRole('switch', { name: 'Summarize the selected text' }).waitFor()
      assert.equal(await page.getByRole('switch', { name: 'Summarize the selected text' }).isChecked(), false)
      assert.equal(await page.getByRole('switch', { name: 'Use these shortcuts' }).isChecked(), true)
    })
  } finally {
    source.kill()
    rmSync(folder, { recursive: true, force: true })
  }
}
