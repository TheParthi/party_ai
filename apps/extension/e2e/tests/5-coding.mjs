// Coding intelligence: problems, code, errors and pictures of code, and what is said about code nobody ran.
import assert from 'node:assert/strict'
import { drag } from '../capture.mjs'
import { answered, ask, signIn } from '../browser.mjs'
import { PARAGRAPH } from '../site.mjs'
import { pageOverlay, until } from '../targets.mjs'

export const options = { scale: 1 }

const QUESTION = 'Problem, code or question'
const ABOUT = 'Your question about the code'
const LANGUAGES = ['Java', 'Python', 'C', 'C++', 'JavaScript', 'TypeScript', 'SQL', 'Go']
const CODE = 'def total(values):\n    result = 0\n    for value in values:\n        result += value\n    return result'
const ERROR = "Traceback (most recent call last):\n  File \"a.py\", line 4, in total\nTypeError: unsupported operand type(s) for +=: 'int' and 'str'"

export default async function ({ test, stack, site, browser, restart }) {
  const { page } = browser
  let panel = await browser.openPanel()
  await signIn(panel, stack.user)
  const count = () => stack.provider.requests.length
  const last = () => stack.provider.requests.at(-1).messages
  const instructions = () => last().find(({ role }) => role === 'system').content
  const asked = () => JSON.stringify(last().at(-1).content)
  const usage = stack.lastUsage
  const paste = (text) =>
    panel.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, text)
  /** An empty conversation is already a new one. */
  const fresh = async () => {
    if (await panel.canPress('New conversation')) await panel.click('New conversation')
  }
  const settled = async (category) => {
    await until(async () => (await usage()).category === category, category)
    await answered(panel)
  }

  await test('the shortcut opens the Code mode, which offers every language', async () => {
    await browser.useShortcut('open-coding')
    await until(() => panel.has(QUESTION), 'the Code mode')
    await panel.click('Programming language')
    const offered = await panel.evaluate(() => [...document.querySelectorAll('[role=option]')].map((option) => option.textContent.trim()))
    assert.deepEqual(offered, LANGUAGES)
    await panel.click('Java')
  })

  await test('a problem is solved in each language, and the code is checked but never called tested', async () => {
    for (const language of LANGUAGES) {
      await fresh()
      await panel.click('Programming language')
      await panel.click(language)
      await until(async () => ((await browser.storage()).session.auth.user.preferences.programming_language ?? 'Java') === language, language)
      await panel.fill(QUESTION, `Double a number, version ${language}.`)
      await panel.click('Solve')
      await answered(panel)
      await panel.seen('Syntax checked. Not compiled or run.')
      const record = await usage()
      assert.deepEqual([record.task_type, record.category, record.language, record.code_check], ['CODING', 'SOLVE', language, 'SYNTAX_OK'])
      assert.equal(record.prompt_template, 'code.solve@1')
    }
    for (const part of ['Brute force', 'Optimized approach', 'Time complexity', 'Edge cases', 'Walkthrough', 'Not executed', 'cannot compile or run']) {
      assert.ok(instructions().includes(part), part)
    }
  })

  await test('the next steps work on the code of the answer, in the same conversation', async () => {
    for (const [label, category] of Object.entries({ Explain: 'EXPLAIN', Optimize: 'OPTIMIZE', Review: 'REVIEW', 'Test cases': 'TEST_CASES' })) {
      await fresh()
      await panel.fill(QUESTION, 'Double a number again.')
      await panel.click('Solve')
      await answered(panel)
      await panel.evaluate((label) => [...document.querySelectorAll('[aria-label="With this code"] button')].find((b) => b.textContent === label).click(), label)
      await settled(category)
      assert.match(asked(), /=== material [0-9a-f]{8}.*func twice/)
      assert.ok(last().length >= 4, 'the earlier messages are part of the request')
    }
  })

  await test('only the code, for beginners', async () => {
    await fresh()
    await panel.click('Explained for')
    await panel.click('For beginners*')
    await until(async () => (await browser.storage()).session.auth.user.preferences.code_level === 'BEGINNER', 'the level')
    await panel.fill(QUESTION, 'Double a number, briefly.')
    await panel.click('Only the code')
    await answered(panel)
    assert.match(instructions(), /wants only the code/)
    await fresh()
    await panel.fill(QUESTION, 'What is a pointer?')
    await panel.click('Send')
    await answered(panel)
    assert.match(instructions(), /is a beginner/)
    assert.equal((await usage()).category, 'ASK')
  })

  await test('pasted code and its error message are sent together, and nothing before that', async () => {
    await fresh()
    const before = count()
    await paste(CODE)
    await panel.seen('def total(values)')
    await paste(ERROR)
    await panel.seen('TypeError')
    assert.equal(count(), before)
    await panel.click('Fix')
    await settled('DEBUG')
    assert.ok(asked().includes('def total(values)') && asked().includes('unsupported operand'))
    assert.match(instructions(), /do not invent one/)
    await ask(panel, 'Why does it fail?', QUESTION)
    await answered(panel)
    assert.ok(JSON.stringify(last()).includes('unsupported operand'), 'a follow-up remembers the error')
  })

  await test('a syntax error in an answer is pointed out', async () => {
    await fresh()
    await ask(panel, 'Write a broken program', QUESTION)
    await answered(panel)
    await panel.seen(/The code may have a syntax error near line \d\./)
    await panel.seen('Not compiled or run.')
    assert.equal((await usage()).code_check, 'SYNTAX_ERROR')
    await panel.click('Fix an error')
    await until(() => panel.has(ABOUT), 'the code to be attached')
    await panel.click('Remove*')
  })

  await test('text selected on the page becomes the problem', async () => {
    await fresh()
    const before = count()
    await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('#p')))
    await panel.click('Selection')
    await panel.seen(PARAGRAPH.slice(0, 40))
    assert.equal(count(), before)
    await panel.click('Solve')
    await settled('SOLVE')
    assert.ok(asked().includes(PARAGRAPH))
  })

  await test('a captured picture is read, corrected by the user, and solved', async () => {
    await fresh()
    const uploads = () => panel.requests.filter(({ url }) => url.endsWith('/answer/image')).length
    const user = await stack.client(stack.user.email, stack.user.password)
    const conversations = async () => (await user('GET', '/conversations?limit=100')).items.length
    const [before, sent] = [await conversations(), uploads()]
    const overlay = await pageOverlay(page)
    await panel.click('Capture')
    await panel.seen('Choose an area on the page.')
    await until(() => page.evaluate(() => document.documentElement.children.length > 2), 'the overlay')
    await drag(page, { x: 200, y: 100 }, { x: 500, y: 300 })
    await overlay.click('Use this area')
    await until(() => panel.canPress('Read the text'), 'the picture')
    assert.equal(uploads(), sent)
    await panel.click('Read the text')
    await until(() => panel.has('Check what was read'), 'the text')
    assert.equal(uploads(), sent + 1)
    assert.equal((await usage()).task_type, 'IMAGE')
    assert.equal(await conversations(), before, 'reading a picture leaves no conversation behind')
    await panel.fill('Check what was read', 'Double a number. Corrected by hand.')
    await panel.click('Use this text')
    await panel.click('Solve')
    await settled('SOLVE')
    assert.ok(asked().includes('Corrected by hand.'))
    assert.equal(await conversations(), before + 1)
  })

  await test('a new answer can be asked for, and the conversation survives a restart of Chrome', async () => {
    const before = count()
    await panel.click('Write the answer again')
    await until(() => count() > before, 'the request')
    await answered(panel)
    assert.ok(asked().includes('Corrected by hand.'))
    browser = await restart()
    await browser.page.goto(site.url)
    panel = await browser.openPanel()
    await panel.click('Menu')
    await panel.click('Conversations')
    await panel.click('Solve this problem in Go*')
    await panel.seen('Syntax checked. Not compiled or run.')
  })

  await test('without a model for coding the mode says so and sends nothing', async () => {
    const [model] = await stack.admin('GET', '/models').then((found) => found.items ?? found)
    await stack.admin('PUT', '/routing/CODING', { is_enabled: false, model_ids: [model.id] })
    try {
      await panel.evaluate(() => location.reload())
      await new Promise((resolve) => setTimeout(resolve, 500))
      await panel.click('Code')
      await panel.seen(/not available|not set up|no model|turned off/i)
      const user = await stack.client(stack.user.email, stack.user.password)
      const before = count()
      await assert.rejects(user('POST', '/answer/code', { action: 'ASK', message: 'Hi' }), /: (4|5)\d\d /)
      assert.equal(count(), before)
    } finally {
      await stack.admin('PUT', '/routing/CODING', { is_enabled: true, model_ids: [model.id] })
    }
  })

  await test('no errors in the console', () => assert.deepEqual([...panel.log, ...browser.workerLog], []))
}
