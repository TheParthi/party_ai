import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { openSite } from '@/test/render-app'
import { user } from '@/test/samples'
import { callAt } from './desktop/call'

const demo = () => screen.findByRole('article', { name: /a page to try Party on/ })
const desktop = () => screen.findByRole('group', { name: /a Windows screen with Party/ })
/** The demos listen a moment after they can be seen. A key was taken when the browser is told to leave it alone. */
const pressAlt = (code: string) => waitFor(() => expect(fireEvent.keyDown(window, { code, altKey: true })).toBe(false))

test('the first page says what Party is and leads to an account', async () => {
  openSite('/')
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('What is Party?')
  expect(screen.getAllByRole('link', { name: 'Make a free account' })[0]).toHaveAttribute('href', '/signup')
  expect(await screen.findAllByText('₹199')).not.toHaveLength(0)
})

test('the demo by mouse: choose a text, press its button, read, close', async () => {
  const { server, actor } = openSite('/')
  const page = await demo()
  await actor.click(within(page).getByRole('button', { name: /^In summer the land/ }))
  await actor.click(within(page).getByRole('button', { name: /Summarize/ }))
  expect(within(page).getByText('Summary')).toBeVisible()
  expect(within(page).getByText('Written in advance for this demo.')).toBeVisible()
  await actor.click(within(page).getByRole('button', { name: 'Close the answer' }))
  expect(within(page).queryByText('Summary')).not.toBeInTheDocument()
  // Nothing in a demo asks an AI, or anybody else.
  expect(server.calls('GET /public/site')).toHaveLength(1)
  expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
})

test('the demo by keyboard: Alt and a letter, and Escape', async () => {
  openSite('/')
  const page = await demo()
  await pressAlt('KeyA')
  expect(within(page).getByRole('status')).toHaveTextContent(/^Answer: The land cools down faster/)
  await pressAlt('KeyC')
  expect(within(page).getByRole('status')).toHaveTextContent(/^Program:/)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(within(page).queryByRole('status')).not.toBeInTheDocument()
})

test('a key that a demo uses does nothing else in the browser, also while it is held down', async () => {
  openSite('/')
  const page = await demo()
  await pressAlt('KeyE')
  expect(fireEvent.keyDown(window, { code: 'KeyE', altKey: true, repeat: true })).toBe(false)
  expect(within(page).getByRole('status')).toHaveTextContent(/^Explanation:/)
  // Keys that no demo uses stay with the browser.
  expect(fireEvent.keyDown(window, { code: 'KeyD', altKey: true })).toBe(true)
  expect(fireEvent.keyDown(window, { code: 'KeyD', altKey: true, repeat: true })).toBe(true)
})

test('a picture of the chart can be taken without a mouse', async () => {
  const { actor } = openSite('/')
  const page = await demo()
  await pressAlt('KeyX')
  expect(within(page).getByRole('status')).toHaveTextContent(/^Answer: July, with 840 mm/)
  // With Shift, only a part: the page waits for a drag, or for this button.
  fireEvent.keyDown(window, { code: 'KeyX', altKey: true, shiftKey: true })
  expect(within(page).getByRole('status')).toHaveTextContent('Drag over the chart')
  await actor.click(within(page).getByRole('button', { name: 'Take all of it' }))
  expect(within(page).getByRole('status')).toHaveTextContent(/^Answer: July, with 840 mm/)
})

test('the call is only listened to after the question about the others', async () => {
  const { actor } = openSite('/')
  const screenOf = await desktop()
  await actor.click(within(screenOf).getByRole('button', { name: /Listen/ }))
  expect(within(screenOf).getByText('Do the others know?')).toBeVisible()
  expect(within(screenOf).queryByText('Conversation')).not.toBeInTheDocument()
  await actor.click(within(screenOf).getByRole('button', { name: 'They know. Start listening' }))
  // Without motion the whole call is there at once.
  expect(within(screenOf).getByText('Conversation')).toBeVisible()
  expect(within(screenOf).getByText(/^₹8,850 a month/)).toBeVisible()
})

test('the call runs through: a question is heard and answered', () => {
  expect(callAt(0).lines).toHaveLength(0)
  const end = callAt(60_000)
  expect(end.question).toMatchObject({ done: true })
  expect(end.question!.answer).toContain('₹53,100')
})

test('somebody with an account is led to the downloads', async () => {
  openSite('/', {}, user())
  await screen.findByRole('heading', { level: 1 })
  expect(screen.queryByRole('link', { name: 'Make a free account' })).not.toBeInTheDocument()
})
