// The whole product in one go, as one person and one administrator use it, including the real admin panel.
// With QA_LIVE_URL, QA_LIVE_KEY and QA_LIVE_MODEL set, a real model answers in place of the scripted one.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { drag, pictureIn } from '../capture.mjs'
import { answered, ask, signIn } from '../browser.mjs'
import { live } from '../stack.mjs'
import { pageOverlay, until } from '../targets.mjs'

export const options = { scale: 1 }

const CONSOLE = 'http://localhost:5189'
const wait = live ? 290_000 : 20_000

/** The built admin panel, talking to the backend of this test. */
async function startConsole(backend) {
  const root = fileURLToPath(new URL('../../../admin-panel', import.meta.url))
  const vite = createRequire(`${root}/package.json`).resolve('vite/package.json').replace('package.json', 'bin/vite.js')
  const server = spawn(process.execPath, [vite, 'preview', '--port', '5189', '--bypass-lock'], { cwd: root, env: { ...process.env, QA_BACKEND_URL: backend.replace('localhost', '127.0.0.1') }, stdio: 'ignore' })
  process.on('exit', () => server.kill())
  await until(() => fetch(CONSOLE).then((response) => response.ok), 'the admin panel. Build it with: npm run build --workspace @quickassist/admin-panel', 15_000)
  return () => server.kill()
}

export default async function ({ test, stack, site, browser, restart }) {
  let panel
  const responses = []
  const done = async () => {
    await answered(panel, wait)
    if (live) console.log(`\n--- ${JSON.stringify((await stack.lastUsage()).latency_ms)} ms\n${await panel.evaluate(() => document.querySelector('main').innerText)}\n`)
  }
  const answer = () => panel.evaluate(() => document.querySelector('main').innerText)
  const records = async () => (await stack.admin('GET', '/usage?limit=100')).items
  // Other files may have used the same backend before.
  const earlier = new Set((await records()).map(({ id }) => id))
  const budget = async () => (await stack.admin('GET', '/overview')).monthly_budget
  const startingBudget = Number((await budget()).used)

  await test('1 to 3: installed, signed in, side panel open', async () => {
    panel = await browser.openPanel()
    await signIn(panel, stack.user)
  })

  await test('4, 5: a general question gets a streamed answer', async () => {
    await ask(panel, live ? 'Explain in two sentences what a closure is.' : 'Explain a closure')
    // The answer grows on screen before it is complete.
    const sizes = new Set()
    await until(async () => {
      sizes.add((await answer()).length)
      return panel.canPress('Write the answer again')
    }, 'the answer', wait)
    assert.ok(sizes.size > 3, `the answer arrived in ${sizes.size} steps`)
    assert.match(await answer(), /function/i)
  })

  await test('6, 7: text selected on the page is explained', async () => {
    await browser.page.evaluate(() => getSelection().selectAllChildren(document.querySelector('#p')))
    await panel.click('Text')
    await panel.click('Selection')
    await panel.seen('The inner function keeps')
    await panel.click('Explain')
    await done()
    const record = await stack.lastUsage()
    assert.deepEqual([record.task_type, record.category, record.status], ['GENERAL_TEXT', 'EXPLAIN', 'SUCCESS'])
  })

  await test('8 to 11: a captured area is previewed, asked about, and answered by a model that sees it', async () => {
    const page = browser.page
    const overlay = await pageOverlay(page)
    await page.evaluate(() => getSelection().removeAllRanges())
    await panel.click('Image')
    await panel.click('Capture')
    await panel.seen('Choose an area on the page.')
    await until(() => page.evaluate(() => document.documentElement.children.length > 2), 'the overlay')
    const { x, y, width, height } = await page.evaluate(() => document.querySelector('h1').getBoundingClientRect().toJSON())
    await drag(page, { x: x - 10, y: y - 10 }, { x: x + width, y: y + height + 10 })
    await overlay.click('Use this area')
    await until(() => pictureIn(panel), 'the preview')
    await ask(panel, 'Which words are in this picture?', 'Your question about the picture')
    await done()
    const record = await stack.lastUsage()
    assert.deepEqual([record.task_type, record.status], ['IMAGE', 'SUCCESS'])
    if (live) assert.match((await answer()).split('Which words are in this picture?').at(-1), /closures in depth/i)
  })

  await test('12 to 14: a problem gets a complete solution in the chosen language', async () => {
    await panel.click('Code')
    await panel.click('New conversation')
    await panel.click('Programming language')
    await panel.click('Python')
    await panel.fill('Problem, code or question', 'Given an array of integers and a target, return the indices of the two numbers that add up to the target. Exactly one solution exists.')
    await panel.click('Solve')
    await done()
    await panel.seen(/Not compiled or run\./)
    const record = await stack.lastUsage()
    assert.deepEqual([record.task_type, record.category, record.language, record.code_check], ['CODING', 'SOLVE', 'Python', 'SYNTAX_OK'])
    if (live) for (const part of ['def ', 'return', 'Time complexity', 'Space complexity', 'Edge cases']) assert.ok((await answer()).includes(part), part)
  })

  await test('15, 16: the same conversation goes on with an error to fix', async () => {
    await panel.evaluate(() => {
      const paste = (text) => {
        const data = new DataTransfer()
        data.setData('text/plain', text)
        document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      }
      paste('def average(numbers):\n    return sum(numbers) / len(numbers)\n\nprint(average([]))')
      return new Promise((resolve) => setTimeout(() => resolve(paste('Traceback (most recent call last):\n  File "a.py", line 4\nZeroDivisionError: division by zero')), 300))
    })
    await panel.seen('ZeroDivisionError')
    await panel.click('Fix')
    await done()
    assert.equal((await stack.lastUsage()).category, 'DEBUG')
    if (live) assert.match(await answer(), /empty|zero/i)
  })

  await test('17 to 19: after a restart of Chrome the user is signed in and the conversation is there', async () => {
    responses.push(...panel.responses)
    browser = await restart()
    await browser.page.goto(site.url)
    panel = await browser.openPanel()
    await panel.click('Menu')
    await panel.click('Conversations')
    await panel.click('Solve this problem in Python*')
    await panel.seen('Find and fix the problem in this code.')
    await panel.seen(/Not compiled or run\./)
  })

  await test('20: the admin panel shows every request with its cost', async () => {
    const stop = await startConsole(stack.origin)
    const page = await browser.context.newPage()
    const problems = []
    page.on('pageerror', (error) => problems.push(error.message))
    try {
      await page.goto(`${CONSOLE}/usage`)
      await page.getByLabel('Email').fill('admin@example.com')
      await page.getByLabel('Password', { exact: true }).fill(stack.password)
      await page.getByRole('button', { name: 'Sign in' }).click()
      const table = page.getByRole('table').filter({ hasText: 'Coding: Solve a problem' }).first()
      await table.waitFor()
      const text = await page.locator('main').innerText()
      for (const expected of ['Coding: Fix an error', 'Text: Explain', stack.user.email, 'Python']) assert.ok(text.includes(expected), expected)
      await page.getByRole('button', { name: /^Details of the request/ }).first().click()
      await page.getByText('Never compiled or run').first().waitFor()
      if (process.env.QA_SHOTS) await page.screenshot({ path: `${process.env.QA_SHOTS}/console-usage.png`, fullPage: true })
      assert.deepEqual(problems, [])
    } finally {
      await page.close()
      stop()
    }
  })

  await test('21: the budget holds exactly the sum of what the requests cost', async () => {
    const all = (await records()).filter(({ id }) => !earlier.has(id))
    assert.equal(all.length, 5)
    for (const { input_tokens, output_tokens, estimated_cost } of all) {
      assert.ok(Math.abs(Number(estimated_cost) - (input_tokens * 100 + output_tokens * 200) / 1e6) < 1e-6)
    }
    const { used, reserved } = await budget()
    const charged = all.reduce((sum, { budget_charge }) => sum + Number(budget_charge), 0)
    assert.ok(Math.abs(Number(used) - startingBudget - charged) < 0.01, `${used} used, ${charged} charged`)
    assert.equal(Number(reserved), 0)
  })

  await test('22: no provider key, password or encryption key in the storage or any response of the extension', async () => {
    responses.push(...panel.responses)
    assert.ok(responses.some((body) => body.includes('"access_token"') || body.includes('event: done')), 'responses were recorded')
    const everything = responses.join('\n') + JSON.stringify(await browser.storage())
    for (const secret of [...stack.serverSecrets, stack.user.password]) assert.ok(!everything.includes(secret))
    console.log(`        ${responses.length} responses, ${everything.length} characters searched`)
  })

  await test('no errors in the console', () => assert.deepEqual([...panel.log, ...browser.workerLog], []))
}
