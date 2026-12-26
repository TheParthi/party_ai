// Signing in through the website, where Google is, and what is left of the plan: in the pill, and in place of an answer.
//
// No browser opens: a debug build writes the address to a file, and this does what a person does on the page.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { browserFile, pause, takesRecording, until } from '../app.mjs'
import { answered, openMenu } from '../steps.mjs'
import { quickPanel } from '../win32.mjs'

export default async function ({ test, stack, restart }) {
  if (!takesRecording) return test('signing in through the website', () => test.leaveOut('Only a debug build keeps the browser closed.'))
  const user = { email: 'ravi@example.com', full_name: 'Ravi Kumar', password: `Ravi-${stack.password}` }
  const { id } = await stack.admin('POST', '/users', user)
  let app = await restart({ alone: true })
  let { bar } = app
  const button = (name) => bar.getByRole('button', { name })
  const pill = () => bar.getByRole('group', { name: 'Party' })
  const left = (words) => pill().getByTitle(`Left: ${words}`).waitFor()

  let token = null
  const website = async (method, path, body) => {
    const response = await fetch(`${stack.origin}/api/v1/auth${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-QA-Client': 'website', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    })
    const text = await response.text()
    assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`)
    return text && JSON.parse(text)
  }
  token = (await website('POST', '/login', { email: user.email, password: user.password })).access_token
  /** Presses the button, and gives the path of the page that the program has opened. */
  const begin = async () => {
    rmSync(browserFile, { force: true })
    await button('Continue with Google').click()
    const address = await until(() => existsSync(browserFile) && readFileSync(browserFile, 'utf8'), 'the page to open')
    assert.match(address, new RegExp(`^${stack.website}/connect/[0-9a-f-]{36}$`))
    return address.replace(`${stack.website}/connect`, '/browser')
  }

  await test('the browser opens the website, both places show the same code, and the card makes room', async () => {
    await bar.getByText('Sign in to continue').waitFor()
    const large = await quickPanel(app)
    const asked = await begin()
    const page = await website('GET', asked)
    assert.equal(page.client, 'desktop')
    await pill().getByText(page.code, { exact: true }).waitFor()
    await until(async () => (await quickPanel(app)).height < 60, 'the window to be as small as the pill')
    assert.ok(large.height > 300)
    // Whatever happens on the page after this, nobody is signed in here.
    await button('Cancel').click()
    await website('POST', `${asked}/agree`)
    await pause(3_000)
    await bar.getByText('Sign in to continue').waitFor()
  })

  await test('a sign-in that was refused on the page is over here too', async () => {
    await website('DELETE', await begin())
    await bar.getByText('This sign-in is over. Start again.').waitFor()
  })

  await test('whoever agrees on the page is signed in here, and stays so', async () => {
    await website('POST', `${await begin()}/agree`)
    await bar.getByText('Waiting for input').waitFor()
    const auth = await app.invoke(bar, 'session_auth')
    assert.equal(auth.user.email, user.email)
    assert.match(auth.accessToken, /^session-\d+$/)
    app = await restart({ alone: true })
    ;({ bar } = app)
    await bar.getByText('Waiting for input').waitFor()
  })

  const plans = await stack.admin('GET', '/plans')
  const [free, pro] = ['Free', 'Pro'].map((name) => plans.find((plan) => plan.product === 'DESKTOP' && plan.name === name))
  const change = ({ id: plan, name, description }, more) => stack.admin('PUT', `/plans/${plan}`, { name, description, is_public: true, ...more })
  const allow = (text_limit) => change(free, { period_days: free.period_days, text_limit, image_limit: free.image_limit, audio_minutes: free.audio_minutes })
  const ask = async (question) => {
    await bar.getByRole('textbox').fill(question)
    await bar.keyboard.press('Enter')
  }

  await test('the pill counts every answer', async () => {
    await left('20 of 20 text, 5 of 5 pictures, 15 of 15 minutes')
    await openMenu(bar)
    await button(/^Send to AI/).click()
    await ask('What is a mutex?')
    await answered(bar)
    await left('19 of 20 text, 5 of 5 pictures, 15 of 15 minutes')
    await pill().getByText('19 text').waitFor()
  })

  // The server of these tests takes no payment online, so a plan is ordered.
  await test('when nothing is left the plans are there, and once one is paid the question is answered by itself', async () => {
    await change(pro, { price: 499, period_days: 30, text_limit: 500, image_limit: 100, audio_minutes: 300 })
    await allow(1)
    const before = stack.provider.requests.length
    await ask('And a semaphore?')
    await bar.getByText(/You have used all 1 answers? to text of your plan/).waitFor()
    assert.equal(stack.provider.requests.length, before, 'no provider was asked')
    await bar.getByRole('region', { name: 'Plans' }).getByText('Pro, ₹499').waitFor()
    assert.equal(await bar.getByRole('link', { name: 'Order Pro' }).getAttribute('href'), `${stack.website}/pricing?plan=${pro.id}`)
    await left('0 of 1 text, 5 of 5 pictures, 15 of 15 minutes')
    await button('Close').click()
    await openMenu(bar)
    await bar.getByText('Text answers used up').waitFor()
    await bar.keyboard.press('Escape')
    await button('Answer').click()
    await bar.getByRole('link', { name: 'Order Pro' }).waitFor()
    // What an administrator gives counts as what is paid does.
    await stack.admin('POST', `/users/${id}/grants`, { product: 'DESKTOP', text_extra: 5, days: 1 })
    await until(() => stack.provider.requests.length === before + 1, 'the question to be asked again', 10_000)
    await answered(bar)
    await bar.getByRole('region', { name: 'Plans' }).waitFor({ state: 'detached' })
    await left('4 of 6 text, 5 of 5 pictures, 15 of 15 minutes')
    await allow(free.text_limit)
  })
}
