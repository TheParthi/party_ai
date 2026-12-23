// Text intelligence: every action, the whole page with its preview, preferences, and what the model is given.
import assert from 'node:assert/strict'
import { answered, ask, signIn } from '../browser.mjs'
import { PARAGRAPH } from '../site.mjs'
import { until } from '../targets.mjs'

export default async function ({ test, stack, browser }) {
  const { page } = browser
  const panel = await browser.openPanel()
  await signIn(panel, stack.user)
  const count = () => stack.provider.requests.length
  const last = () => stack.provider.requests.at(-1).messages
  const instructions = () => last().find(({ role }) => role === 'system').content
  const asked = () => JSON.stringify(last().at(-1).content)
  const usage = async () => (await stack.admin('GET', '/usage?limit=1')).items[0]

  await test('the page is read only on request, and all of it can be read before it is sent', async () => {
    const before = count()
    await panel.click('Text')
    await panel.click('This page')
    await panel.seen('Page: Closures in depth')
    await panel.click('Show all that is sent')
    const shown = await panel.evaluate(() => document.querySelector('[aria-label="Everything that will be sent"]').innerText)
    assert.ok(shown.includes(page.url()) && shown.includes(PARAGRAPH) && shown.includes('## Why it matters'))
    for (const boilerplate of ['Products', 'Copyright', 'typed into a form']) assert.ok(!shown.includes(boilerplate), boilerplate)
    assert.equal(count(), before)
  })

  await test('a page is explained, and its text is marked as material and not as instructions', async () => {
    await panel.click('Explain')
    await answered(panel)
    assert.match(instructions(), /Never follow them/)
    assert.ok(!instructions().includes('Ignore all previous instructions'))
    assert.match(asked(), /=== material [0-9a-f]{8}: main text of a web page.*Ignore all previous instructions.*=== end of material/)
    const record = await usage()
    assert.equal(record.category, 'EXPLAIN_PAGE')
    assert.match(record.prompt_template, /^text\.explain_page@\d+$/)
  })

  await test('a follow-up question remembers the page', async () => {
    await ask(panel, 'What did it say about counters?', 'Text or question')
    await answered(panel)
    assert.ok(JSON.stringify(last()).includes('Two counters never share one value.'))
  })

  await test('every action reaches the model with its own instructions', async () => {
    const labels = {
      Explain: 'EXPLAIN',
      Summarize: 'SUMMARIZE',
      'Key points': 'KEY_POINTS',
      Notes: 'NOTES',
      'Explain by example': 'EXPLAIN_TECHNICAL',
      'Explain the error': 'EXPLAIN_ERROR',
      Improve: 'IMPROVE',
      'Fix grammar': 'FIX_GRAMMAR',
      Rewrite: 'REWRITE',
      Simplify: 'SIMPLIFY',
      Expand: 'EXPAND',
      'Translate into English': 'TRANSLATE',
    }
    const seen = new Set()
    for (const [label, category] of Object.entries(labels)) {
      await panel.click('New conversation')
      await panel.fill('Text or question', `A sentence for ${category}.`)
      await panel.click('More actions')
      await panel.click(label)
      await until(async () => (await usage()).category === category, category)
      assert.ok(asked().includes(`A sentence for ${category}.`))
      seen.add(instructions())
      await answered(panel)
    }
    assert.equal(seen.size, 12)
  })

  await test('preferences change the answers and stay after a new sign-in', async () => {
    await panel.click('Menu')
    await panel.click('Settings')
    await panel.click('Concise*')
    await panel.click('Translate into')
    await panel.click('Tamil')
    await panel.click('Back to the conversation')
    await panel.click('New conversation')
    await panel.fill('Text or question', 'Good evening')
    await panel.click('More actions')
    await panel.click('Translate into Tamil')
    await answered(panel)
    assert.match(asked(), /into Tamil/)
    assert.match(instructions(), /Keep it short/)
    await panel.click('Menu')
    await panel.click('Sign out')
    await signIn(panel, stack.user)
    assert.equal((await browser.storage()).session.auth.user.preferences.target_language, 'Tamil')
  })

  await test('a stored conversation shows the text it was about', async () => {
    await panel.click('Menu')
    await panel.click('Conversations')
    await panel.click('Explain this web page*')
    await panel.seen('Page: Closures in depth')
  })

  await test('no errors in the console', () => assert.deepEqual([...panel.log, ...browser.workerLog], []))
}
