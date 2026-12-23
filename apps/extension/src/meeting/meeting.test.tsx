import { act, screen, waitFor, within } from '@testing-library/react'
import type { Listening, ListeningHandlers, SpeechEvent } from '@/platform'
import { signOut } from '@/api/session'
import { meeting } from '@/panel/meeting/store'
import { platform } from '~/platform'
import { chromeMock, EXTENSION_ID } from '~/test/chrome'
import { config, intent, renderPanel } from '~/test/render-panel'
import { answerEvents, events, problem, signedInServer } from '~/test/server'
import { placeOf } from './places'

const speech = { model: 'Parakeet', languages: ['English'], max_minutes: 180 }
const READY: SpeechEvent = { type: 'ready', ...speech }
const said = (text: string, number: number, change = {}): SpeechEvent => ({ type: 'final', source: 'MEETING', number, text, start: number * 5, end: number * 5 + 2, work_ms: 80, ...change })
const asked = (text: string, number: number, category = 'TECHNICAL') => ({ type: 'question', source: 'MEETING', number, text, category, start: number * 5 }) as SpeechEvent
const DEADLOCK = 'What is a deadlock'

async function openMeeting(answers = { config: config({ speech }) }) {
  const server = await signedInServer()
  const user = await renderPanel(server, answers)
  const listening = { pause: vi.fn(), resume: vi.fn(), stop: vi.fn() } satisfies Listening
  let handlers!: ListeningHandlers
  const start = vi.spyOn(platform.listener!, 'start').mockImplementation((_sources, given) => {
    handlers = given
    return Promise.resolve(listening)
  })
  onTestFinished(() => meeting.forget())
  await intent({ kind: 'meeting' })
  const hear = (...list: SpeechEvent[]) => act(() => list.forEach(handlers.onEvent))
  const begin = async () => {
    await user.click(await screen.findByRole('checkbox', { name: /Everyone I will hear knows/ }))
    await user.click(screen.getByRole('button', { name: 'Start listening' }))
    hear(READY)
  }
  return { server, user, listening, start, hear, begin, end: (reason: string | null) => act(() => handlers.onEnd(reason)) }
}

test('nothing is heard before the user has confirmed that the others know', async () => {
  const { user, start, begin } = await openMeeting()
  const button = await screen.findByRole('button', { name: 'Start listening' })
  expect(button).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: /Only the meeting/ }))
  await begin()
  expect(start.mock.calls[0]![0]).toEqual(['MEETING'])
  expect(screen.getByRole('region', { name: 'Listening' })).toBeVisible()
})

test('a question waits for the user, and only then goes to the server with what was said before it', async () => {
  const { server, user, hear, begin } = await openMeeting()
  server.on('POST /answer/meeting', events(...answerEvents('Two threads wait for each other.', null)))
  await user.type(await screen.findByRole('textbox', { name: /About you/ }), 'I maintain the database.')
  await begin()
  hear(said('Let us talk ab', 0, { type: 'partial' }), said('Let us talk about databases', 0), said(DEADLOCK, 1), asked(DEADLOCK, 1), said('Take your time', 2))
  expect(screen.queryByText('Let us talk ab')).not.toBeInTheDocument()
  expect(server.sent('/answer/meeting')).toHaveLength(0)

  await user.click(screen.getByRole('button', { name: 'Length: Short' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'Detailed' }))
  await user.click(screen.getByRole('button', { name: 'Suggest an answer' }))
  expect(await screen.findByText('Two threads wait for each other.')).toBeVisible()
  expect(server.sent('/answer/meeting')[0]!.body).toEqual({
    question: DEADLOCK,
    category: 'TECHNICAL',
    transcript: [{ source: 'MEETING', text: 'Let us talk about databases' }],
    notes: 'I maintain the database.',
    response_style: 'DETAILED',
    stream: true,
  })
  await user.click(await screen.findByRole('button', { name: 'Suggest another answer' }))
  await waitFor(() => expect(server.sent('/answer/meeting')).toHaveLength(2))
})

test('a suggestion that is being read stays when the next question comes', async () => {
  const { server, user, hear, begin } = await openMeeting()
  server.on('POST /answer/meeting', events(...answerEvents('Two threads wait for each other.', null)))
  await begin()
  hear(said(DEADLOCK, 1), asked(DEADLOCK, 1))
  await user.click(screen.getByRole('button', { name: 'Suggest an answer' }))
  await screen.findByText('Two threads wait for each other.')
  hear(said('How do you avoid it', 2), asked('How do you avoid it', 2, 'FOLLOW_UP'))
  expect(screen.getByText('Two threads wait for each other.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Later question' }))
  expect(screen.getByRole('heading', { name: 'Follow-up question' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Suggest an answer' })).toBeVisible()
})

test('suggestions come by themselves only when the user has asked for that', async () => {
  const { server, user, hear, begin } = await openMeeting()
  server.on('POST /answer/meeting', problem(429, 'rate_limited', 'Too many questions. Wait a moment.'))
  await user.click(await screen.findByRole('checkbox', { name: /every question at once/ }))
  await begin()
  hear(said(DEADLOCK, 1), asked(DEADLOCK, 1))
  expect(await screen.findByText('Too many questions. Wait a moment.')).toBeVisible()
  expect(server.sent('/answer/meeting')).toHaveLength(1)
})

test('a new question never takes the place of the one about to be answered', async () => {
  const { server, user, hear, begin } = await openMeeting()
  server.on('POST /answer/meeting', events(...answerEvents('An answer.', null)))
  await begin()
  hear(said(DEADLOCK, 1), asked(DEADLOCK, 1), said('How do you avoid it', 2), asked('How do you avoid it', 2))
  await user.click(screen.getByRole('button', { name: 'Suggest an answer' }))
  expect(server.sent('/answer/meeting')[0]!.body).toMatchObject({ question: DEADLOCK })
  await user.click(screen.getByRole('button', { name: 'New question' }))
  expect(screen.queryByRole('button', { name: 'New question' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Suggest an answer' })).toBeVisible()
})

test('with suggestions at once, two questions in a row both get one', async () => {
  const { server, user, hear, begin } = await openMeeting()
  server.on('POST /answer/meeting', events(...answerEvents('An answer.', null)))
  await user.click(await screen.findByRole('checkbox', { name: /every question at once/ }))
  await begin()
  hear(said(DEADLOCK, 1), asked(DEADLOCK, 1), said('How do you avoid it', 2), asked('How do you avoid it', 2))
  await waitFor(() => expect(meeting.get().questions.map(({ suggestion }) => suggestion?.status)).toEqual(['complete', 'complete']))
  expect(server.sent('/answer/meeting').map(({ body }) => (body as { question: string }).question)).toEqual([DEADLOCK, 'How do you avoid it'])
  expect(meeting.get().current).toBe(meeting.get().questions[0]!.key)
})

test('a suggestion stays when another one fails', async () => {
  const { server, user, hear, begin } = await openMeeting()
  server.on('POST /answer/meeting', events(...answerEvents('Two threads wait for each other.', null)))
  await begin()
  hear(said(DEADLOCK, 1), asked(DEADLOCK, 1))
  await user.click(screen.getByRole('button', { name: 'Suggest an answer' }))
  await screen.findByText('Two threads wait for each other.')
  server.on('POST /answer/meeting', problem(429, 'rate_limited', 'Too many questions. Wait a moment.'))
  await user.click(await screen.findByRole('button', { name: 'Suggest another answer' }))
  expect(await screen.findByText('Too many questions. Wait a moment.')).toBeVisible()
  expect(screen.getByText('Two threads wait for each other.')).toBeVisible()
})

test('clearing can be undone, but not after signing out', async () => {
  const { user, hear, begin } = await openMeeting()
  await begin()
  hear(said('We release on Friday', 1))
  await user.click(screen.getByRole('button', { name: 'Clear the meeting' }))
  hear(said('Something new', 2))
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  expect(meeting.get().lines.map(({ text }) => text)).toEqual(['We release on Friday', 'Something new'])
  const undo = meeting.clear()
  act(() => meeting.forget())
  undo()
  expect(meeting.get().lines).toEqual([])
})

test('silence is said', async () => {
  const { begin } = await openMeeting()
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => void vi.useRealTimers())
  await begin()
  expect(screen.getByText('Words appear here as soon as somebody speaks.')).toBeVisible()
  act(() => vi.advanceTimersByTime(20_000))
  expect(screen.getByText(/Nothing heard yet/)).toBeVisible()
})

test('any sentence can be answered', async () => {
  const { user, hear, begin } = await openMeeting()
  await begin()
  hear(said('Tell the room about caching', 3))
  await user.click(screen.getByRole('button', { name: /Tell the room about caching/ }))
  expect(within(screen.getByRole('region', { name: 'Question' })).getByText('Tell the room about caching')).toBeVisible()
})

test('the bar is on every page, pauses, and stops at once', async () => {
  const { user, listening, hear, begin, end } = await openMeeting()
  await begin()
  await user.click(screen.getByRole('button', { name: 'Back to the conversation' }))
  const bar = within(screen.getByRole('region', { name: 'Listening' }))
  await user.click(bar.getByRole('button', { name: 'Pause' }))
  expect(listening.pause).toHaveBeenCalledOnce()
  expect(bar.getByRole('status')).toHaveTextContent('Paused')
  // A new connection does not end the pause.
  hear({ type: 'interrupted' }, READY)
  expect(bar.getByRole('status')).toHaveTextContent('Paused')
  await user.click(bar.getByRole('button', { name: 'Go on' }))
  // One key must not end a meeting.
  const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
  await user.keyboard('{Escape}')
  expect(close).not.toHaveBeenCalled()
  await user.click(bar.getByRole('button', { name: 'Stop listening' }))
  expect(listening.stop).toHaveBeenCalledOnce()
  expect(screen.queryByRole('region', { name: 'Listening' })).not.toBeInTheDocument()
  // The last words may still arrive.
  hear(said('Goodbye', 9))
  end(null)
  expect(meeting.get().lines.at(-1)).toMatchObject({ text: 'Goodbye', isFinal: true })
})

test('times go on after an interruption, and lines keep their order', async () => {
  const { hear, begin } = await openMeeting()
  await begin()
  hear(said('First', 1), said('half a sen', 2, { type: 'partial' }))
  vi.spyOn(Date, 'now').mockReturnValue(meeting.get().startedAt + 60_000)
  hear({ type: 'interrupted' }, READY, said('Third', 1), said('Second', 0, { source: 'MICROPHONE' }))
  expect(meeting.get().lines.map(({ text, start }) => [text, start])).toEqual([['First', 5], ['Second', 60], ['Third', 65]])
})

test('why it ended is said, and what was said stays until it is cleared', async () => {
  const { user, hear, begin, end } = await openMeeting()
  await begin()
  hear(said('We release on Friday', 1))
  end('The tab with the meeting was closed or left, so listening has ended.')
  expect(await screen.findByText('We release on Friday')).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('The tab with the meeting was closed')
  await user.click(screen.getByRole('button', { name: 'Clear the meeting' }))
  expect(meeting.get().lines).toEqual([])
})

test('signing out ends listening and forgets everything', async () => {
  const { server, listening, hear, begin } = await openMeeting()
  server.on('POST /auth/logout', new Response(null, { status: 204 }))
  await begin()
  hear(said('A secret', 1))
  await act(() => signOut())
  expect(listening.stop).toHaveBeenCalled()
  expect(meeting.get()).toMatchObject({ status: 'off', lines: [], notes: '' })
})

test('a server without a speech model says so', async () => {
  await openMeeting({ config: config() })
  expect(await screen.findByText('Your server cannot listen yet.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Start listening' })).not.toBeInTheDocument()
})

test.each([
  ['https://meet.google.com/abc-defg-hij', 'Meet - Weekly planning', 'Google Meet', 'Weekly planning', /Muting yourself/],
  ['https://meet.google.com/', 'Google Meet', 'Google Meet', '', /Open the meeting/],
  ['https://teams.microsoft.com/v2/', '(2) Planning | Microsoft Teams', 'Microsoft Teams', 'Planning', /Join in the browser/],
  ['https://teams.live.com/v2/', 'Microsoft Teams', 'Microsoft Teams', '', /Join in the browser/],
  ['https://meet.google.com.example.com/abc-defg-hij', 'Fake', 'Listen to this tab', 'Fake', /any tab/],
  [undefined, '', 'Listen to a meeting', '', /toolbar/],
])('%s', (url, title, name, shown, hint) => {
  const place = placeOf({ url, title })
  expect([place.name, place.title]).toEqual([name, shown])
  expect(place.hint).toMatch(hint)
})

test('the toolbar icon is marked for as long as the panel listens', async () => {
  await import('~/background/index')
  const chrome = chromeMock()
  const connect = (url: string, name = 'listening') => {
    const gone: (() => void)[] = []
    const port = { name, sender: { id: EXTENSION_ID, url }, disconnect: vi.fn(), onDisconnect: { addListener: (listener: () => void) => gone.push(listener) } }
    return { port, close: () => gone.forEach((listener) => listener()) }
  }
  const { showListening } = await import('~/background/listening')
  const other = connect('https://example.com/')
  showListening(other.port as never)
  expect(other.port.disconnect).toHaveBeenCalled()
  expect(chrome.action.setBadgeText).not.toHaveBeenCalled()
  const panel = connect(`chrome-extension://${EXTENSION_ID}/panel.html`)
  showListening(panel.port as never)
  expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: 'ON' })
  panel.close()
  expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' })
})
