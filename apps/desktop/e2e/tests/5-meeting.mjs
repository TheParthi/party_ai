// Listening in the real application, with the real speech model. A recording takes the place of the speaker and the
// microphone: a test must not listen to the person who works at this computer.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { until } from '../app.mjs'
import { signIn } from '../steps.mjs'
import { isShown, windowsOf } from '../win32.mjs'

export const settings = { welcomed: true, closeToTray: true }

export default async function ({ test, stack, gate, restart }) {
  if (!stack.canListen) return console.log('  LEFT OUT  needs the debug build and the speech model (npm run speech:install)')
  const folder = mkdtempSync(join(tmpdir(), 'quickassist-speech-'))
  const sound = join(folder, 'meeting.wav')
  const script = fileURLToPath(new URL('../../../../infrastructure/scripts/speak.ps1', import.meta.url))
  assert.equal(spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, sound]).status, 0)
  const app = await restart({ sound })
  const { page } = app
  const title = async () => (await windowsOf(app.child.pid)).filter(({ title }) => title.includes('Listening')).length
  let began = 0
  const start = async () => {
    await page.getByRole('checkbox', { name: /Everyone I will hear/ }).click()
    await page.getByRole('button', { name: 'Start listening' }).click()
    began = Date.now()
  }
  const bar = page.getByRole('region', { name: 'Listening' })
  const transcript = page.getByRole('log')
  try {
    await test('it listens only after the user has confirmed that the others know', async () => {
      await signIn(page, stack.user)
      await page.getByRole('navigation').getByRole('button', { name: 'Meeting' }).click()
      assert.equal(await page.getByRole('button', { name: 'Start listening' }).isDisabled(), true)
      assert.equal(await title(), 0)
      await start()
      await bar.getByText('Listening').waitFor()
      assert.equal(await title(), 1, 'the taskbar says so')
    })

    await test('what is said while it still connects is not lost', async () => {
      await transcript.getByText(/good morning/i).waitFor({ timeout: 30_000 })
    })

    await test('what the computer plays becomes text and a question', async () => {
      await transcript.getByText('database migration is almost finished').waitFor({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Suggest an answer' }).click({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Suggest another answer' }).waitFor()
      assert.match(JSON.stringify(stack.provider.requests.at(-1).messages), /difference between a process and a thread/)
    })

    await test('it goes on after the connection broke, with what was said meanwhile', async () => {
      app.expected = [/./]
      gate.shut()
      const early = Date.now() - began
      await bar.getByText('Reconnecting').waitFor()
      // The next question is spoken from 18.8 to 21.7 seconds after the beginning. The one after it begins at 24.1.
      await until(() => Date.now() - began > 22_000, 'the question to be over', 25_000)
      gate.open()
      await bar.getByText('Listening').waitFor({ timeout: 20_000 })
      await transcript.getByText(/most difficult part of your project/i).waitFor({ timeout: 15_000 })
      if (early < 18_500) assert.equal(await transcript.getByText(/two threads write to the same variable/i).count(), 1)
      else console.log('        the break came too late to say something about the question before it')
    })

    await test('the token never reaches the page', async () => {
      const seen = await page.evaluate(() => JSON.stringify([...performance.getEntries().map(({ name }) => name), document.documentElement.innerHTML]))
      assert.doesNotMatch(seen, /eyJ[\w-]+\.[\w-]+\./)
    })

    await test('closing the window ends it', async () => {
      await app.invoke(page, 'close_main', { keepRunning: true })
      await until(async () => !(await isShown(app)), 'the window to close')
      await until(async () => (await bar.count()) === 0, 'the bar to go')
      assert.equal(await title(), 0)
    })
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
