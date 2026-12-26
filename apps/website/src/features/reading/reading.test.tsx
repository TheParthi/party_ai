import { screen, waitFor, within } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { site, user } from '@/test/samples'

const NOBODY = { business_name: '', business_address: '', support_email: '', support_phone: '', complaints_person: '' }
const open = (path: string, changes = {}) => openSite(path, { 'GET /public/site': site(changes) })
const part = (name: string | RegExp) => screen.findByRole('region', { name })
const box = async () =>
  (await screen.findByText(/^(?!Loading)/, { selector: '[aria-label^="Party:"] p.text-xl' })).parentElement!

test('contact says how to reach the owner, and who takes complaints', async () => {
  open('/contact')
  const address = within(await part('Where are you?'))
  expect(address.getByRole('link', { name: 'help@party.example' })).toHaveAttribute('href', 'mailto:help@party.example')
  expect(address.getByRole('link', { name: '+91 98765 43210' })).toHaveAttribute('href', 'tel:+919876543210')
  expect(address.getByText(/Asha Rao Software/).closest('address')).toHaveTextContent('12 Lake Road Chennai 600001')
  expect(within(await part('Who takes complaints?')).getByText('Meera Nair')).toBeVisible()
  expect(await box()).toHaveTextContent('Write to help@party.example, or call +91 98765 43210.')
})

test.each(['/about', '/contact', '/terms', '/privacy'])('%s says what the owner has not entered', async (path) => {
  open(path, NOBODY)
  expect(await screen.findByText(/name and the postal address of who runs Party have not been entered/)).toBeVisible()
  const main = screen.getByRole('main')
  for (const link of within(main).getAllByRole('link')) {
    expect(link.getAttribute('href')).not.toMatch(/^(mailto|tel):/)
    expect(link).toHaveTextContent(/\w/)
  }
  expect(main).not.toHaveTextContent(/ ,| \.|\bnull\b|undefined/)
})

test('a name without an address asks only for the address', async () => {
  open('/terms', { business_address: '' })
  expect(await screen.findByText(/^The postal address of who runs Party has not been entered/)).toBeVisible()
  expect(screen.getByText(/^Between you and Asha Rao Software\./)).toBeVisible()
})

test('the times are the ones that an administrator has set', async () => {
  open('/privacy', { conversation_days: 90, image_days: 1 })
  expect(await box()).toHaveTextContent('We keep your conversations for 90 days after you last used them')
  const kept = within(await part('What do you keep, and how long?'))
  expect(kept.getByRole('row', { name: /^Conversations/ })).toHaveTextContent(
    '90 days after you last used them, or until you delete them',
  )
  expect(kept.getByRole('row', { name: /^Pictures/ })).toHaveTextContent(
    'If you turn on "Keep pictures with conversations": 1 day',
  )
  expect(kept.getByRole('row', { name: /^Sound/ })).toHaveTextContent('Never stored')
})

test('without a time limit, conversations stay until they are deleted', async () => {
  open('/privacy')
  expect(await box()).toHaveTextContent('We keep your conversations until you delete them')
})

test('the companies that write the answers are named', async () => {
  open('/privacy', { ai_providers: ['Anthropic', 'Google Gemini', 'Groq'] })
  expect(await part('What is sent for an answer?')).toHaveTextContent(': Anthropic, Google Gemini and Groq.')
})

test('Razorpay and the sender of emails appear only when they get something', async () => {
  const { server } = open('/privacy', { online_payment: 'LIVE' })
  const others = await part('Who else gets something?')
  expect(others).toHaveTextContent(/Razorpay, when you pay/)
  expect(others).toHaveTextContent(/It shows us the mobile number and how you paid/)
  expect(others).toHaveTextContent(/delivers our emails/)
  server.on('GET /public/site', site())
})

test('while people pay the owner directly and no email is sent, neither is named', async () => {
  open('/privacy', { online_payment: 'OFF', password_links: false })
  const others = await part('Who else gets something?')
  expect(others).not.toHaveTextContent(/Razorpay|emails/)
  expect(await part('What about cookies?')).not.toHaveTextContent(/Razorpay/)
})

test('a call: which program asks by itself, and where the sound goes', async () => {
  open('/privacy')
  const sent = await part('What is sent for an answer?')
  expect(sent).toHaveTextContent('The Windows app does this by itself for every question it hears')
  expect(sent).toHaveTextContent(
    'The extension does it when you press the button for a question, or by itself for every question if you turn that on',
  )
  expect(sent).toHaveTextContent('goes to our own server, never to an AI company')
})

test('refunds: the time to ask for one is the one that is set, and it says how long it takes', async () => {
  open('/refunds', { refund_days: 10, online_payment: 'LIVE' })
  expect(await box()).toHaveTextContent('tell us within 10 days after you paid')
  expect(await part('How long does it take?')).toHaveTextContent('5 to 7 working days')
  expect(await part('How do I ask for it?')).toHaveTextContent('Write to help@party.example from the address')
})

test('refunds: who ends an account decides what happens to the money', async () => {
  open('/refunds')
  expect(await part('When do I get a refund?')).toHaveTextContent('We close your account although you broke no rule')
  const not = await part('When do I not get a refund?')
  expect(not).toHaveTextContent('You deleted your account while a plan was running')
  expect(not).toHaveTextContent('We closed your account because you broke the terms')
})

test.each([
  ['named while there is one', {}, 1],
  ['not named without one', { extension: { plans: [] } }, 0],
])('refunds: a free plan is %s', async (_, changes, times) => {
  open('/refunds', changes)
  const not = within(await part('When do I not get a refund?'))
  expect(not.queryAllByText(/Each product has a free plan/)).toHaveLength(times)
})

test('the terms are numbered, in the list and above the text', async () => {
  open('/terms')
  expect(await screen.findByRole('heading', { level: 2, name: '4 What may I not do?' })).toBeVisible()
  const lists = within(screen.getByRole('navigation', { name: 'Questions' })).getAllByRole('list')
  for (const list of lists) expect(within(list).getAllByRole('listitem')).toHaveLength(13)
})

test('an address with a part opens at that part, also when the text comes later', async () => {
  const seen: string[] = []
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    seen.push(this.id)
  })
  openSite('/privacy#kept', {
    'GET /public/site': () => new Promise<object>((resolve) => setTimeout(() => resolve(site()), 60)),
  })
  await part('What do you keep, and how long?')
  await waitFor(() => expect(seen).toContain('kept'))
})

test('a text that cannot be loaded can be asked for again', async () => {
  const { server, actor } = openSite('/terms', { 'GET /public/site': () => fail(503, 'unavailable', 'Down') })
  const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 10_000 })
  server.on('GET /public/site', site())
  await actor.click(again)
  expect(await part('What may I not do?')).toBeVisible()
})

test('the page after leaving is only for somebody who has left', async () => {
  const { router } = openSite('/deleted', {}, user())
  await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  expect(await screen.findByRole('link', { name: 'Your account' })).toBeVisible()
})
