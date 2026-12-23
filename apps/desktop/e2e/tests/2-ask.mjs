// Text, code and pictures through the real program, and what the browser extension of the same person sees of it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { until } from '../app.mjs'
import { answered, ask, go, signIn } from '../steps.mjs'

const clipboard = {
  read: () => execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8' }),
  kinds: () => execFileSync('powershell', ['-NoProfile', '-STA', '-Command', 'Add-Type -A System.Windows.Forms; ([Windows.Forms.Clipboard]::GetDataObject()).GetFormats() -join ","'], { encoding: 'utf8' }).trim(),
  write: (text) => execFileSync('powershell', ['-NoProfile', '-Command', '$input | Set-Clipboard'], { input: text }),
}

export default async function ({ test, stack, app }) {
  const { page } = app
  const mode = (name) => page.getByRole('tab', { name }).click()
  const last = () => stack.lastUsage()

  await test('sign in', () => signIn(page, stack.user))

  await test('an answer is written while it arrives', async () => {
    await ask(page, 'Explain a closure')
    const sizes = new Set()
    await until(async () => {
      sizes.add(await page.locator('main').evaluate((main) => main.innerText.length))
      return page.getByRole('button', { name: 'Write the answer again' }).isVisible()
    }, 'the answer', 20_000)
    assert.ok(sizes.size > 3, `it arrived in ${sizes.size} steps`)
  })

  await test('Stop ends the request at the provider too', async () => {
    await ask(page, 'Answer slowly')
    await page.getByText('Sentence number 2.').waitFor()
    await page.getByRole('button', { name: 'Stop' }).click()
    await page.getByRole('button', { name: 'Stop' }).waitFor({ state: 'detached' })
    // Not only the newest record: the clock of the database can jump a little, which changes their order.
    await until(async () => (await stack.admin('GET', '/usage?limit=20')).items.some(({ status }) => status === 'CANCELLED'), 'the record of the stopped answer')
  })

  await test('Paste takes the text on the clipboard, and only when it is pressed', async () => {
    // All desktops share one clipboard, and the user may be using it.
    if (!process.env.QA_CLIPBOARD) test.leaveOut('set QA_CLIPBOARD=1 to let it use the clipboard')
    const kinds = clipboard.kinds()
    const before = clipboard.read()
    if (kinds && !/Text/.test(kinds)) test.leaveOut('the clipboard holds something that is not text')
    try {
      clipboard.write('Mitochondria make energy for the cell.')
      await mode('Text')
      await page.getByRole('button', { name: 'Paste' }).click()
      await page.getByText('Mitochondria make energy').first().waitFor()
    } finally {
      if (before.trim()) clipboard.write(before.replace(/\r?\n$/, ''))
    }
    await page.getByRole('button', { name: 'Summarize' }).click()
    await answered(page)
    const { task_type, category, status } = await last()
    assert.deepEqual([task_type, category, status], ['GENERAL_TEXT', 'SUMMARIZE', 'SUCCESS'])
  })

  await test('code is solved in the chosen language', async () => {
    await mode('Code')
    await page.getByRole('combobox', { name: 'Programming language' }).click()
    await page.getByRole('option', { name: 'Go', exact: true }).click()
    await page.getByRole('textbox').fill('Double a number')
    await page.getByRole('button', { name: 'Solve', exact: true }).click()
    await page.getByText('func twice').waitFor()
    await answered(page)
    const { task_type, language } = await last()
    assert.deepEqual([task_type, language], ['CODING', 'Go'])
  })

  await test('conversations, preferences and usage are those of the account', async () => {
    const asExtension = await stack.client(stack.user.email, stack.user.password)
    const { items } = await asExtension('GET', '/conversations')
    assert.ok(items.length > 0)
    assert.equal((await asExtension('GET', '/auth/me')).preferences.programming_language, 'Go')
    await asExtension('PATCH', `/conversations/${items[0].id}`, { title: 'Renamed in the browser' })
    await go(page, 'Conversations')
    await page.getByRole('main').getByText('Renamed in the browser').waitFor()
    await go(page, 'Usage')
    const { totals } = await asExtension('GET', '/assistant/usage')
    await page.getByText(new RegExp(`^${totals.requests} requests`)).waitFor()
    await go(page, 'Models')
    await page.getByText('Test model').first().waitFor()
  })
}
