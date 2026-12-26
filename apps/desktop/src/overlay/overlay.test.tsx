import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { mockWindows } from '@tauri-apps/api/mocks'
import userEvent from '@testing-library/user-event'
import { followOtherPages, restoreSession } from '@/api/session'
import { chat } from '@/panel/chat'
import { meeting } from '@/panel/meeting/store'
import { followSession, getWorkspace, update } from '@/panel/workspace'
import { App } from '../app'
import type { Shortcut, Shortcuts } from '../native'
import { loadSettings } from '../settings'
import { ALLOWANCE, Rust, SITE } from '../test/rust'
import { getBar, resetBar, resizeCard, SMALLEST } from './store'

const row = (action: Shortcut['action'], keys: string | null, change: Partial<Shortcut> = {}): Shortcut => ({ action, keys, enabled: true, default: keys, warning: null, problem: null, ...change })
const KEYS: Shortcuts = { revision: 1, on: true, actions: [row('capture', 'Ctrl+2'), row('listen', 'Ctrl+3'), row('hide', 'Ctrl+1'), row('send', 'Ctrl+Enter'), row('cancel', 'Esc'), row('pause', null)] }

let rust: Rust
let grown: (() => void)[]
beforeEach(() => {
  rust = new Rust()
  mockWindows('panel')
  rust.commands.shortcuts_get = () => KEYS
  rust.commands.shortcuts_mode = () => KEYS
  grown = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        grown.push(changed)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
    meeting.forget()
    chat.startNew()
    resetBar()
    update({ pictures: [], draft: '', notice: null })
  })
})

async function start() {
  followOtherPages()
  onTestFinished(followSession())
  await loadSettings()
  await restoreSession()
  render(<App />)
  return userEvent.setup()
}
const pill = () => screen.findByRole('group', { name: 'Party' })
async function openMenu(tab?: string) {
  const user = await start()
  await user.click(within(await pill()).getByTitle('Open the menu'))
  if (tab) await user.click(screen.getByRole('tab', { name: tab }))
  return user
}
const tell = (kind: string, more = {}) => act(() => rust.emit('intent', { kind, ...more }))
const picture = (isSent = false) => ({ id: 'p1', dataUrl: 'data:image/png;base64,AA==', width: 40, height: 30, name: 'Part of the screen', isCaptured: true, isSent })
const event = (name: string, data: object) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
const BODY =
  event('start', { request_id: 'r1', conversation_id: 'c1', provider: 'Local', model: 'Small' }) +
  event('delta', { text: 'Forty-two.' }) +
  event('done', { request_id: 'r1', conversation_id: 'c1', message_id: 'm1', source_shortened: false, code_checks: [], finish_reason: 'stop' })
function answers(path: string, body = BODY) {
  const sent: Record<string, unknown>[] = []
  rust.http[`POST ${path}`] = (request) => {
    sent.push(JSON.parse(request.body ?? '{}'))
    return { headers: { 'content-type': 'text/event-stream' }, body }
  }
  return sent
}

test('the pill waits for input, with the keys the user has', async () => {
  await start()
  const bar = await pill()
  expect(within(bar).getByRole('status')).toHaveTextContent('Waiting for input')
  expect(await within(bar).findByLabelText('Ctrl+2')).toBeInTheDocument()
  expect(within(bar).getByLabelText('Ctrl+3')).toBeInTheDocument()
  await act(() => rust.emit('shortcuts-changed', { ...KEYS, on: false }))
  // Keys that do nothing are not shown. The buttons still work.
  expect(within(bar).queryByLabelText('Ctrl+2')).not.toBeInTheDocument()
  fireEvent.click(within(bar).getByRole('button', { name: 'Capture' }))
  await waitFor(() => expect(rust.called('capture_start')).toHaveLength(1))
})

test('the window is told the size of what it shows', async () => {
  await start()
  await pill()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 420.4, height: 46 } as DOMRect)
  act(() => grown[0]!())
  act(() => grown[0]!())
  expect(rust.called('panel_fit')).toEqual([{ width: 421, height: 46 }])
})

test('a movement drags the bar, a press does not', async () => {
  await start()
  const words = within(await pill()).getByTitle('Open the menu')
  fireEvent.pointerDown(words, { button: 0, screenX: 10, screenY: 10 })
  fireEvent.pointerMove(words, { buttons: 1, screenX: 12, screenY: 11 })
  expect(rust.called('plugin:window|start_dragging')).toHaveLength(0)
  fireEvent.pointerMove(words, { buttons: 1, screenX: 30, screenY: 11 })
  expect(rust.called('plugin:window|start_dragging')).toHaveLength(1)
})

test('the menu takes the place of the pill, and Escape gives it back', async () => {
  const user = await openMenu()
  expect(screen.queryByRole('group', { name: 'Party' })).not.toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Home' })).toHaveFocus()
  for (const name of ['Take screenshot', 'Send to AI', 'Conversation mode', 'Hide / show']) expect(screen.getByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tab', { name: 'Settings' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(await pill()).toBeInTheDocument()
})

test('working in another program closes the menu, but not while something is typed', async () => {
  const user = await openMenu('Settings')
  await user.type(screen.getByRole('textbox', { name: 'Additional prompt' }), 'Hi')
  fireEvent.blur(window)
  expect(screen.getByRole('tab', { name: 'Settings' })).toBeInTheDocument()
  await user.click(screen.getByRole('tab', { name: 'Home' }))
  fireEvent.blur(window)
  expect(await pill()).toBeInTheDocument()
})

test('the buttons of the menu hide and quit', async () => {
  const user = await openMenu()
  await user.click(screen.getByRole('button', { name: 'Quit Party' }))
  expect(rust.called('quit_app')).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: /^Hide \/ show/ }))
  expect(rust.called('panel_hide')).toHaveLength(1)
  expect(await pill()).toBeInTheDocument()
})

const budget = { scope: 'USER', period: 'MONTHLY', amount: '100', used: '40', reserved: '0', remaining: '60', currency: 'INR', warning_threshold_percent: 80, resets_at: '2027-01-01T00:00:00Z', state: 'OK' }
const totals = { requests: 3, succeeded: 3, failed: 0, cancelled: 0, rejected: 0, input_tokens: 10, output_tokens: 20, total_tokens: 30, estimated_cost: '1.5', requests_without_cost: 0, budget_charge: '2', fallback_requests: 0, average_latency_ms: 5 }
test.each([
  [[], 'No spending limit is set for you'],
  [[budget, { ...budget, scope: 'GLOBAL', remaining: '900' }], /₹60\.00 left until/],
  [[{ ...budget, state: 'EXHAUSTED', remaining: '0' }], /Budget used up until/],
])('the banner says what is left (%#)', async (budgets, words) => {
  rust.http['GET /assistant/usage'] = () => ({ body: { since: '2026-12-01T00:00:00Z', currency: 'INR', totals, by_provider: [], by_model: [], budgets } })
  const user = await openMenu()
  expect(await screen.findByText(words)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'See plan' }))
  // A customer pays for a plan, so what the answers cost is not shown.
  expect(await screen.findByRole('heading', { name: '3 requests this month' })).toBeInTheDocument()
  expect(screen.queryByText(/₹1\.50/)).not.toBeInTheDocument()
  expect(screen.getAllByText('Ready')).toHaveLength(4)
})

const usage = (budgets: object[] = []) => () => ({ body: { since: '2026-12-01T00:00:00Z', currency: 'INR', totals, by_provider: [], by_model: [], budgets } })
const planOf = (change: object) => () => ({ body: { ...ALLOWANCE, ...change } })

test('the menu says what the plan still allows, and Plans shows it with the way to more', async () => {
  rust.http['GET /assistant/usage'] = usage()
  rust.http['GET /account/allowance'] = planOf({})
  const user = await openMenu()
  expect(await screen.findByText('17 text answers, 1 image answer, 12 minutes of listening left')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'See plan' }))
  const plan = within(await screen.findByRole('region', { name: 'Your plan' }))
  expect(plan.getByRole('heading', { name: 'Free' })).toBeInTheDocument()
  expect(plan.getByText('Starts again on 11 January')).toBeInTheDocument()
  expect(plan.getByRole('meter', { name: 'Windows app, listening' })).toHaveAttribute('aria-valuetext', '3 of 15 minutes used')
  expect(plan.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', 'http://localhost:5200/pricing')
})

test.each([
  [{ allowances: [{ ...ALLOWANCE.allowances[0], used: 20 }, ALLOWANCE.allowances[1]] }, 'Text answers used up', true],
  [{ source: 'NONE', plan_name: null, renews_at: null, allowances: [{ ...ALLOWANCE.allowances[0], used: 0, limit: 0 }] }, 'You have no plan for this app yet', true],
  [{ source: 'ADMINISTRATOR', allowances: ALLOWANCE.allowances.map((one) => ({ ...one, limit: null })) }, 'No spending limit is set for you', false],
])('the menu tells every kind of plan (%#)', async (change, words, sells) => {
  rust.http['GET /assistant/usage'] = usage()
  rust.http['GET /account/allowance'] = planOf(change)
  const user = await openMenu()
  expect(await screen.findByText(words)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'See plan' }))
  const plan = within(await screen.findByRole('region', { name: 'Your plan' }))
  if (sells) expect(plan.getByRole('link', { name: 'See plans' })).toBeInTheDocument()
  else expect(plan.queryByRole('link')).not.toBeInTheDocument()
})

const [TEXT, IMAGE, AUDIO] = ALLOWANCE.allowances as [(typeof ALLOWANCE.allowances)[0], (typeof ALLOWANCE.allowances)[0], (typeof ALLOWANCE.allowances)[0]]
const MESSAGE = 'You have used all 20 answers to text of your plan. They start anew on 11 January.'
const usedUp = () => ({ status: 402, body: { error: { code: 'allowance_used', message: MESSAGE } } })

test('a question that the plan no longer covers offers the plans, and is answered once one is paid', async () => {
  rust.http['GET /public/site'] = () => ({ body: SITE })
  rust.http['GET /account/allowance'] = planOf({ allowances: [{ ...TEXT, used: 20 }, IMAGE, AUDIO] })
  rust.http['POST /answer/text/stream'] = usedUp
  const user = await start()
  await pill()
  await tell('send')
  await user.type(await screen.findByLabelText('Your question'), 'One more?{Enter}')
  expect(await screen.findByText(MESSAGE)).toBeInTheDocument()
  const plans = within(await screen.findByRole('region', { name: 'Plans' }))
  const buy = plans.getByRole('link', { name: 'Buy Plus' })
  expect(buy).toHaveAttribute('href', 'http://localhost:5200/pricing?plan=plus')
  expect(buy).toHaveAttribute('target', '_blank')
  expect(within(await pill()).getByText('0 text')).toHaveClass('text-danger')
  // Paid in the browser. The person comes back, and does not have to ask again.
  const sent = answers('/answer/text/stream')
  rust.http['GET /account/allowance'] = planOf({ source: 'PLAN', plan_name: 'Plus', allowances: [{ ...TEXT, used: 0, limit: 500 }, IMAGE, AUDIO] })
  fireEvent.focus(window)
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  expect(sent).toHaveLength(1)
  expect(screen.queryByRole('region', { name: 'Plans' })).not.toBeInTheDocument()
  expect(await within(await pill()).findByText('500 text')).toBeInTheDocument()
})

test('the pill shows what is left of the plan, and reads it again after every answer', async () => {
  const read = vi.fn(planOf({}))
  rust.http['GET /account/allowance'] = read
  answers('/answer/auto')
  await start()
  const bar = await pill()
  const left = await within(bar).findByTitle('Left: 17 of 20 text, 1 of 5 pictures, 12 of 15 minutes')
  expect(left).toHaveTextContent('17 text, 1 picture, 12 min left')
  expect(within(left).getByText('1 picture')).toHaveClass('text-warning')
  expect(within(left).getByText('17 text')).not.toHaveClass('text-warning')
  const before = read.mock.calls.length
  rust.http['GET /account/allowance'] = read.mockImplementation(planOf({ allowances: [{ ...TEXT, used: 4 }, IMAGE, AUDIO] }))
  await tell('selection', { action: 'ANSWER', selection: { text: 'Six times seven?', title: '', url: '' } })
  expect(await within(bar).findByText('16 text')).toBeInTheDocument()
  expect(read.mock.calls.length).toBe(before + 1)
  // Somebody comes back, perhaps from the website.
  read.mockImplementation(planOf({ source: 'PLAN', allowances: [{ ...TEXT, used: 0, limit: 500 }, IMAGE, AUDIO] }))
  fireEvent.focus(window)
  expect(await within(bar).findByText('500 text')).toBeInTheDocument()
})

test.each([
  [{ source: 'ADMINISTRATOR', allowances: ALLOWANCE.allowances.map((one) => ({ ...one, limit: null })) }, 'No limits'],
  [{ source: 'NONE', plan_name: null, renews_at: null, allowances: ALLOWANCE.allowances.map((one) => ({ ...one, used: 0, limit: 0 })) }, 'No plan yet'],
  [{ source: 'PLAN', allowances: [{ ...TEXT, limit: null }, { ...IMAGE, used: 0, limit: 1500 }, { ...AUDIO, limit: null }] }, '1,500 pictures left'],
])('the pill tells every kind of plan (%#)', async (change, words) => {
  rust.http['GET /account/allowance'] = planOf(change)
  await start()
  await waitFor(async () => expect((await pill()).querySelector('.left')).toHaveTextContent(new RegExp(`^${words}$`)))
})

test.each([
  ['Waiting for input', () => ({ status: 500, body: { error: { code: 'internal_error', message: 'No.' } } })],
  ['Your server does not answer', () => null],
])('what is left is no guess: nothing is shown where the server has not said it (%s)', async (words, reply) => {
  rust.http['GET /account/allowance'] = reply
  await start()
  await waitFor(() => expect(rust.requests.some(({ url }) => url.endsWith('/account/allowance'))).toBe(true))
  await waitFor(async () => expect(within(await pill()).getByRole('status')).toHaveTextContent(words))
  expect((await pill()).querySelector('.left')).toBeNull()
})

test('the banner says when an administrator has not set up a model', async () => {
  const config = rust.http['GET /assistant/config']!
  rust.http['GET /assistant/config'] = (request) => ({ body: { ...(config(request)!.body as object), ready: ['GENERAL_TEXT'] } })
  await openMenu()
  expect(await screen.findByText('No model for screenshots is set up')).toBeInTheDocument()
})

test('settings are saved with the account, and the opacity on this computer', async () => {
  const saved: unknown[] = []
  rust.http['PATCH /auth/me'] = (request) => {
    const change = JSON.parse(request.body!)
    saved.push(change)
    const { preferences, ...rest } = change
    return { body: { ...rust.auth!.user, ...rest, preferences: { ...rust.auth!.user.preferences, ...preferences } } }
  }
  const user = await openMenu('Settings')
  await user.click(screen.getByRole('radio', { name: 'Light' }))
  await waitFor(() => expect(rust.called('settings_change')).toEqual([{ change: { barTheme: 'LIGHT' } }]))
  await act(() => rust.emit('settings-changed', rust.settings))
  expect(document.documentElement).not.toHaveClass('dark')
  await user.click(screen.getByRole('radio', { name: 'Dark' }))
  await act(() => rust.emit('settings-changed', rust.settings))
  expect(document.documentElement).toHaveClass('dark')
  for (const name of ['Language', 'Type', 'Code']) expect(screen.getByRole('combobox', { name })).toBeInTheDocument()
  await user.type(screen.getByRole('textbox', { name: 'Additional prompt' }), 'Use short words.')
  expect(screen.getByText('16/1500')).toBeInTheDocument()
  await waitFor(() => expect(saved.at(-1)).toEqual({ preferences: { custom_instructions: 'Use short words.' } }), { timeout: 3_000 })
  fireEvent.change(screen.getByRole('slider', { name: 'Chat opacity' }), { target: { value: '80' } })
  expect(document.documentElement.style.getPropertyValue('--glass-opacity')).toBe('0.8')
  await waitFor(() => expect(rust.called('settings_change').at(-1)).toEqual({ change: { opacity: 80 } }))
  expect(screen.getByText('v0.18.3')).toBeInTheDocument()
})

test('a resume is uploaded, and what was found can be corrected and removed', async () => {
  const saved: unknown[] = []
  const keep = (preferences: object) => (rust.auth!.user = { ...rust.auth!.user, preferences: { ...rust.auth!.user.preferences, ...preferences } })
  rust.http['PATCH /auth/me'] = (request) => {
    const { preferences } = JSON.parse(request.body!)
    saved.push(preferences)
    return { body: keep(preferences) }
  }
  rust.http['POST /assistant/resume'] = () => ({ status: 422, body: { error: { code: 'invalid_input', message: 'There is almost no text in this file.' } } })
  const user = await openMenu('Settings')
  await user.click(screen.getByRole('button', { name: /^Your resume/ }))
  expect(await screen.findByRole('button', { name: 'Upload your resume' })).toBeInTheDocument()
  const file = new File(['Java developer'], 'resume.txt', { type: 'text/plain' })
  await user.upload(screen.getByLabelText('Resume file'), file)
  expect(await screen.findByRole('alert')).toHaveTextContent('There is almost no text in this file.')
  rust.http['POST /assistant/resume'] = () => ({ body: keep({ field: 'Backend development', background: '- Payments service' }) })
  await user.upload(screen.getByLabelText('Resume file'), file)
  expect(await screen.findByRole('textbox', { name: 'Your field' })).toHaveValue('Backend development')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'What Party knows about you' })).toHaveValue('- Payments service')
  expect(JSON.parse(rust.requests.filter(({ url }) => url.endsWith('/assistant/resume')).at(-1)!.body!)).toEqual({ data: btoa('Java developer') })
  // The rules of the bar for typing hold here too: a pause saves.
  await user.type(screen.getByRole('textbox', { name: 'Your field' }), ', Java')
  await waitFor(() => expect(saved).toEqual([{ field: 'Backend development, Java' }]), { timeout: 3_000 })
  await user.click(screen.getByRole('button', { name: 'Clear both fields' }))
  await waitFor(() => expect(saved.at(-1)).toEqual({ field: '', background: '' }))
  expect(await screen.findByRole('button', { name: 'Upload your resume' })).toBeInTheDocument()
  const field = screen.getByRole('textbox', { name: 'Your field' })
  expect(field).toHaveValue('')
  expect(saved).toHaveLength(2)
  // Without a resume it can be written. Saving does not take the cursor away.
  await user.type(field, 'Nursing')
  await waitFor(() => expect(saved.at(-1)).toEqual({ field: 'Nursing' }), { timeout: 3_000 })
  expect(await screen.findByRole('button', { name: 'Upload another resume' })).toBeInTheDocument()
  expect(field).toHaveFocus()
})

test('shortcuts are changed in the menu, and Escape goes back one step', async () => {
  const user = await openMenu('Settings')
  await user.click(screen.getByRole('button', { name: /^Edit shortcuts/ }))
  expect(await screen.findByRole('button', { name: /Change the keys for: Capture the screen. Now Ctrl\+2/ })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(await screen.findByRole('button', { name: /^Edit shortcuts/ })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^More settings/ }))
  expect(await screen.findByRole('combobox', { name: 'Length' })).toBeInTheDocument()
})

test('the profile opens the full window and signs out', async () => {
  const user = await openMenu('Profile')
  expect(screen.getByText('asha@example.com')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Open the full window/ }))
  expect(rust.called('panel_expand')).toEqual([{ conversation: null }])
  await user.click(within(await pill()).getByTitle('Open the menu'))
  await user.click(screen.getByRole('tab', { name: 'Profile' }))
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await waitFor(() => expect(rust.called('session_sign_out')).toHaveLength(1))
})

test('a captured picture waits in the pill until it is sent', async () => {
  const sent = answers('/answer/image')
  const user = await start()
  const bar = await pill()
  act(() => update({ pictures: [picture()], mode: 'image' }))
  expect(within(bar).getByRole('status')).toHaveTextContent('Picture ready')
  await waitFor(() => expect(rust.called('panel_state').at(-1)).toMatchObject({ writing: false, waiting: true }))
  expect(sent).toHaveLength(0)
  await user.click(await within(bar).findByRole('button', { name: /Send/ }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ action: 'QUESTION', images: [{ name: 'Part of the screen' }] })
  expect(await screen.findByRole('region', { name: 'Answer' })).toBeInTheDocument()
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  await waitFor(() => expect(rust.called('panel_state').at(-1)).toMatchObject({ writing: false, waiting: false, reading: true }))
})

const PNG = 'data:image/png;base64,AA=='
const capturedNow = async (answer: boolean) => {
  const { readyPicture } = await import('../test/picture')
  readyPicture()
  await tell('image', { image: { dataUrl: PNG, width: 40, height: 30, name: 'Part of the screen' }, answer })
}

test('a capture from the bar is answered at once, in a conversation of its own', async () => {
  const sent = answers('/answer/image')
  const user = await start()
  await user.click(within(await pill()).getByRole('button', { name: /Capture/ }))
  expect(rust.called('capture_start')).toEqual([{ atOnce: true, wholeScreen: true }])
  await capturedNow(true)
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  await capturedNow(true)
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({ action: 'QUESTION', conversation_id: null })
  expect(sent[1]!.images).toHaveLength(1)
})

test('a part of the screen can be chosen from the menu', async () => {
  const user = await start()
  await user.click(within(await pill()).getByRole('button', { name: /Waiting for input/ }))
  await user.click(await screen.findByRole('tab', { name: 'Home' }))
  await user.click(await screen.findByRole('button', { name: /Take a part/ }))
  expect(rust.called('capture_start')).toEqual([{ atOnce: true, wholeScreen: false }])
})

test('a capture for a question of the user waits, and one beside it too', async () => {
  const sent = answers('/answer/image')
  const user = await start()
  const bar = await pill()
  await capturedNow(false)
  await user.click(await within(bar).findByRole('button', { name: /Add/ }))
  expect(rust.called('capture_start')).toEqual([{ atOnce: false, wholeScreen: true }])
  expect(sent).toHaveLength(0)
})

test('below an answer there is one line for a follow-up, and all other ways are one press away', async () => {
  answers('/answer/auto', BODY.replace('Forty-two.', '```python\\nprint(42)\\n```'))
  const code = answers('/answer/code')
  const plain = answers('/answer/text/stream')
  const user = await start()
  await pill()
  await tell('selection', { action: 'ANSWER', selection: { text: 'Print 42', title: '', url: '' } })
  const field = await screen.findByLabelText('Follow-up question')
  await waitFor(() => expect(chat.get().activity).toBe('idle'))
  expect(screen.queryByRole('tab', { name: 'Image' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  await user.type(field, 'How fast is it?{Enter}')
  await waitFor(() => expect(code).toHaveLength(1))
  expect(code[0]).toMatchObject({ action: 'ASK', message: 'How fast is it?', conversation_id: 'c1' })
  expect(plain).toHaveLength(0)
  await waitFor(() => expect(screen.getByLabelText('Follow-up question')).toHaveValue(''))
  fireEvent.change(screen.getByLabelText('Follow-up question'), { target: { value: 'x'.repeat(1_003) } })
  expect(screen.getByRole('alert')).toHaveTextContent('3 characters too long')
  await user.click(screen.getByRole('button', { name: 'More ways to ask' }))
  expect(await screen.findByRole('tab', { name: 'Image' })).toBeInTheDocument()
})

test('a follow-up about a picture takes the picture along', async () => {
  const sent = answers('/answer/image')
  const user = await start()
  await pill()
  await capturedNow(true)
  const field = await screen.findByLabelText('Follow-up question')
  await waitFor(() => expect(chat.get().activity).toBe('idle'))
  await user.type(field, 'Why?{Enter}')
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({ message: 'Why?', conversation_id: 'c1', images: [{ name: 'Part of the screen' }] })
})

test('one shortcut hides the answer and shows it again', async () => {
  answers('/answer/auto')
  await start()
  await pill()
  await tell('selection', { action: 'ANSWER', selection: { text: 'Six times seven?', title: '', url: '' } })
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  await tell('result', { show: false })
  expect(screen.queryByText('Forty-two.')).not.toBeInTheDocument()
  await tell('result', { show: false })
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  // The bar was hidden with the answer open: showing it must not close the answer.
  await tell('result', { show: true })
  expect(screen.getByText('Forty-two.')).toBeInTheDocument()
})

test('an answer with code gets a larger card, with a size of its own', async () => {
  vi.stubGlobal('screen', { availWidth: 1920, availHeight: 1040 })
  answers('/answer/auto', BODY.replace('Forty-two.', '```python\\nprint(42)\\n```'))
  await start()
  await pill()
  await tell('open', { mode: 'ask' })
  const card = () => screen.getByRole('region', { name: 'Answer' })
  expect(card()).toHaveStyle({ width: '600px' })
  await tell('selection', { action: 'ANSWER', selection: { text: 'Print 42', title: '', url: '' } })
  await waitFor(() => expect(card()).toHaveStyle({ width: '920px', height: '780px' }))
  act(() => resizeCard('code', { width: 1000, height: 700 }))
  expect(card()).toHaveStyle({ width: '1000px' })
  expect(getBar().sizes.text.width).toBe(600)
})

test('the shortcut for sending sends the picture, or opens the field when there is none', async () => {
  const sent = answers('/answer/image')
  await start()
  await pill()
  await tell('send')
  expect(await screen.findByLabelText('Your question')).toBeInTheDocument()
  expect(sent).toHaveLength(0)
  act(() => update({ pictures: [picture()], mode: 'image' }))
  await tell('send')
  await waitFor(() => expect(sent).toHaveLength(1))
})

test('without a model for pictures nothing is sent, and the card says why', async () => {
  const config = rust.http['GET /assistant/config']!
  rust.http['GET /assistant/config'] = (request) => ({ body: { ...(config(request)!.body as object), ready: ['GENERAL_TEXT'] } })
  await start()
  await pill()
  await waitFor(() => expect(rust.requests.some(({ url }) => url.endsWith('/assistant/config'))).toBe(true))
  act(() => update({ pictures: [picture()] }))
  await tell('send')
  expect(await screen.findByRole('button', { name: 'Check again' })).toBeInTheDocument()
  expect(rust.requests.some(({ url }) => url.endsWith('/answer/image'))).toBe(false)
})

test('selected text is answered in the card, which closes without losing it', async () => {
  answers('/answer/auto')
  const user = await start()
  await pill()
  await tell('selection', { action: 'ANSWER', selection: { text: 'Six times seven?', title: '', url: '' } })
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByText('Forty-two.')).not.toBeInTheDocument()
  await user.click(within(await pill()).getByRole('button', { name: 'Answer' }))
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
})

test('a problem is said where it can be read', async () => {
  await start()
  await pill()
  await tell('problem', { message: 'Select some text first.' })
  expect(await screen.findByText('Select some text first.')).toBeInTheDocument()
})

function hears() {
  let events!: { onmessage: (event: unknown) => void }
  rust.commands.listen_start = (args) => {
    events = args.events as typeof events
    return null
  }
  return (event: object) => act(() => events.onmessage(event))
}

test('listening asks first; the same keys then start and stop it', async () => {
  const say = hears()
  await start()
  await pill()
  await tell('listen')
  expect(await screen.findByRole('heading', { name: 'Do the others know?' })).toBeInTheDocument()
  expect(rust.called('listen_start')).toHaveLength(0)
  await tell('listen')
  await waitFor(() => expect(rust.called('listen_start')).toHaveLength(1))
  expect(rust.called('listen_start')[0]).toMatchObject({ sources: ['MEETING'] })
  await say({ type: 'ready' })
  expect(within(await pill()).getByRole('status')).toHaveTextContent('Listening')
  await tell('pause')
  expect(within(await pill()).getByRole('status')).toHaveTextContent('Paused')
  expect(rust.called('listen_order')).toEqual([{ order: 'pause' }])
  await tell('listen')
  expect(within(await pill()).getByRole('status')).toHaveTextContent('Waiting for input')
  expect(rust.called('listen_order').at(-1)).toEqual({ order: 'stop' })
})

test('while it listens, one key answers what was just said, and others go through the questions', async () => {
  const say = hears()
  const sent = answers('/answer/meeting')
  await start()
  await pill()
  await tell('listen')
  await screen.findByRole('heading', { name: 'Do the others know?' })
  await tell('listen')
  await waitFor(() => expect(rust.called('listen_start')).toHaveLength(1))
  await say({ type: 'ready' })
  await waitFor(() => expect(rust.called('panel_state').at(-1)).toMatchObject({ hearing: true, reading: true }))
  await say({ type: 'final', source: 'MEETING', number: 0, text: 'Tell us about indexes.', start: 0, end: 1 })
  await say({ type: 'final', source: 'MICROPHONE', number: 0, text: 'Sure.', start: 2, end: 3 })
  expect(sent).toHaveLength(0)
  await tell('send')
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ question: 'Tell us about indexes.' })
  expect(await screen.findByText('Forty-two.')).toBeInTheDocument()
  // The next question is answered and shown without a press, because nothing is being written.
  await waitFor(() => expect(meeting.get().questions[0]!.suggestion!.status).toBe('complete'))
  await say({ type: 'final', source: 'MEETING', number: 1, text: 'What is a join?', start: 4, end: 5 })
  await say({ type: 'question', source: 'MEETING', number: 1, text: 'What is a join?', category: 'TECHNICAL', start: 4 })
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(within(screen.getByRole('group', { name: 'Suggestion' })).getByText('What is a join?')).toBeInTheDocument()
  await tell('step', { by: -1 })
  expect(within(screen.getByRole('group', { name: 'Suggestion' })).getByText('Tell us about indexes.')).toBeInTheDocument()
  await tell('listen')
})

test('while it listens the minutes are counted, and the plans are offered when nothing is left', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval'] })
  onTestFinished(() => void vi.useRealTimers())
  const say = hears()
  rust.http['GET /public/site'] = () => ({ body: SITE })
  rust.http['GET /account/allowance'] = planOf({})
  await start()
  const bar = await pill()
  await tell('listen')
  await screen.findByRole('heading', { name: 'Do the others know?' })
  await tell('listen')
  await waitFor(() => expect(rust.called('listen_start')).toHaveLength(1))
  await say({ type: 'ready' })
  expect(await within(await pill()).findByText('12 min')).toBeInTheDocument()
  rust.http['GET /account/allowance'] = planOf({ allowances: [{ ...TEXT, used: 20 }, IMAGE, { ...AUDIO, used: 210 }] })
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  expect(await within(await pill()).findByText('11 min')).toBeInTheDocument()

  // The answers to text run out first, then the minutes.
  rust.http['POST /answer/meeting'] = usedUp
  await say({ type: 'final', source: 'MEETING', number: 0, text: 'What is a join?', start: 0, end: 1 })
  await say({ type: 'question', source: 'MEETING', number: 0, text: 'What is a join?', category: 'TECHNICAL', start: 0 })
  const suggestion = within(await screen.findByRole('group', { name: 'Suggestion' }))
  expect(await suggestion.findByText(MESSAGE)).toBeInTheDocument()
  expect(await suggestion.findByRole('link', { name: 'Buy Plus' })).toBeInTheDocument()

  rust.http['GET /account/allowance'] = planOf({ allowances: [TEXT, IMAGE, { ...AUDIO, used: 900 }] })
  await say({ type: 'ended', problem: 'You have used all 15 minutes of listening of your plan.' })
  expect(await within(bar.isConnected ? bar : await pill()).findByText('0 min')).toHaveClass('text-danger')
  expect(await screen.findByText('You have used all 15 minutes of listening of your plan.')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Buy Plus' })).toBeInTheDocument()
})

test('what was said in one breath before the question goes with it', async () => {
  const say = hears()
  const sent = answers('/answer/meeting')
  await start()
  await pill()
  await tell('listen')
  await screen.findByRole('heading', { name: 'Do the others know?' })
  await tell('listen')
  await waitFor(() => expect(rust.called('listen_start')).toHaveLength(1))
  await say({ type: 'ready' })
  const line = 'I have a table of employees with id and salary. How do I find the highest salary?'
  await say({ type: 'final', source: 'MEETING', number: 0, text: line, start: 0, end: 6 })
  await say({ type: 'question', source: 'MEETING', number: 0, text: 'How do I find the highest salary?', category: 'CODING', start: 0 })
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ question: 'How do I find the highest salary?', transcript: [{ source: 'MEETING', text: line }] })
  // A line that is the question itself is not sent twice.
  await waitFor(() => expect(meeting.get().questions[0]!.suggestion!.status).toBe('complete'))
  await say({ type: 'final', source: 'MEETING', number: 1, text: 'What is a join?', start: 7, end: 8 })
  await say({ type: 'question', source: 'MEETING', number: 1, text: 'What is a join?', category: 'TECHNICAL', start: 7 })
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1]).toMatchObject({ transcript: [{ source: 'MEETING', text: line }] })
  await tell('listen')
})

test('earlier and later answers are one key apart', async () => {
  const opened: string[] = []
  const item = (id: string) => ({ id, title: `Question ${id}`, created_at: '2026-12-24T08:00:00Z', updated_at: '2026-12-24T08:00:00Z' })
  rust.http['GET /conversations'] = () => ({ body: { items: ['new', 'middle', 'old'].map(item), total: 3, limit: 50, offset: 0 } })
  for (const id of ['new', 'middle', 'old']) rust.http[`GET /conversations/${id}`] = () => (opened.push(id), { body: { ...item(id), messages: [], total_messages: 0 } })
  const user = await start()
  await pill()
  await tell('open', { mode: 'ask' })
  await tell('step', { by: -1 })
  await waitFor(() => expect(chat.get()).toMatchObject({ conversationId: 'new', activity: 'idle' }))
  await user.click(screen.getByRole('button', { name: 'Earlier answer' }))
  await waitFor(() => expect(chat.get()).toMatchObject({ conversationId: 'middle', activity: 'idle' }))
  await tell('step', { by: 1 })
  await waitFor(() => expect(chat.get()).toMatchObject({ conversationId: 'new', activity: 'idle' }))
  await tell('step', { by: 1 })
  expect(await screen.findByText('This is the latest answer.')).toBeInTheDocument()
  expect(opened).toEqual(['new', 'middle', 'new'])
})

test('hidden while it listens, a sign stays; what was open comes back', async () => {
  const say = hears()
  const user = await start()
  await pill()
  await tell('listen')
  await user.click(await screen.findByRole('radio', { name: 'Others and me' }))
  await user.click(screen.getByRole('switch', { name: /Suggest an answer to every question/ }))
  await user.click(screen.getByRole('button', { name: /^They know. Start listening/ }))
  expect(rust.called('listen_start')[0]).toMatchObject({ sources: ['MICROPHONE', 'MEETING'] })
  expect(meeting.get().auto).toBe(false)
  await say({ type: 'ready' })
  await say({ type: 'final', source: 'MEETING', number: 0, text: 'Hello all.', start: 0, end: 1 })
  expect(screen.getByText('Hello all.')).toBeInTheDocument()
  await tell('tuck')
  expect(screen.queryByText('Hello all.')).not.toBeInTheDocument()
  expect(within(await pill()).getByRole('status')).toHaveTextContent('Listening')
  expect(within(await pill()).getByRole('button', { name: 'Stop listening' })).toBeInTheDocument()
  await tell('tuck')
  expect(screen.getByText('Hello all.')).toBeInTheDocument()
  // It broke off while it was small: the reason must be seen.
  await tell('tuck')
  await say({ type: 'ended', problem: 'The microphone was unplugged.' })
  expect(await screen.findByText('The microphone was unplugged.')).toBeInTheDocument()
})

test('the card has a size of its own, also from the keyboard', async () => {
  const user = await start()
  await pill()
  await tell('open', { mode: 'ask' })
  act(() => resizeCard('text', { width: 600, height: 500 }))
  screen.getByRole('button', { name: /^Size of the card/ }).focus()
  await user.keyboard('{ArrowRight}')
  expect(getBar().sizes.text).toEqual({ width: 640, height: 500 })
  act(() => resizeCard('text', { width: 1, height: 1 }))
  expect(getBar().sizes.text).toEqual(SMALLEST)
  expect(JSON.parse(localStorage.getItem('qa-card')!)).toEqual(SMALLEST)
})

test('Escape stops the answer first, then closes the card', async () => {
  const user = await start()
  await pill()
  await tell('open', { mode: 'ask' })
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('region', { name: 'Answer' })).not.toBeInTheDocument()
  expect(getWorkspace().view).toBe('chat')
})

/** Somebody who signs in on the website. `agree` and `refuse` are what happens there. */
function website() {
  const signedIn = rust.auth
  rust.auth = null
  rust.http['GET /public/site'] = () => ({ body: SITE })
  let answer!: { resolve: (reply: object) => void; reject: (problem: string) => void }
  rust.commands.session_sign_in_with_browser = (args) =>
    new Promise((resolve, reject) => {
      answer = { resolve, reject }
      ;(args.codes as { onmessage: (code: string) => void }).onmessage('KX4-9TP')
    })
  return {
    agree: () => {
      rust.auth = signedIn
      return act(async () => answer.resolve({ status: 200, headers: {}, body: '' }))
    },
    refuse: (message: string) => act(async () => answer.resolve({ status: 410, headers: {}, body: JSON.stringify({ error: { code: 'sign_in_over', message } }) })),
    fail: (problem: string) => act(async () => answer.reject(problem)),
  }
}

test('Google and every other way to sign in are on the website, and the bar gets small meanwhile', async () => {
  const { agree, refuse } = website()
  const user = await start()
  await user.click(await screen.findByRole('button', { name: 'Continue with Google' }))
  // The card would lie over the page to sign in on.
  expect(screen.queryByText('Sign in to continue')).not.toBeInTheDocument()
  const status = within(await pill()).getByRole('status')
  await waitFor(() => expect(status).toHaveTextContent('Go on in your browser The page there shows the same codeKX4-9TP'))
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  const [{ id }] = rust.called('session_sign_in_with_browser') as [{ id: string }]
  expect(rust.called('session_stop_waiting')).toEqual([{ id }])
  expect(await screen.findByText('Sign in to continue')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Continue with Google' }))
  await refuse('This sign-in is over. Start again.')
  expect(await screen.findByRole('alert')).toHaveTextContent('This sign-in is over. Start again.')
  await user.click(screen.getByRole('button', { name: 'Continue with Google' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await agree()
  await waitFor(async () => expect(within(await pill()).getByRole('status')).toHaveTextContent('Waiting for input'))
  expect(rust.called('session_stop_waiting')).toHaveLength(1)
})

test.each([
  ['cannot be reached', () => null],
  ['is just starting', () => ({ status: 502, headers: { 'content-type': 'text/html' }, body: '<h1>Bad gateway</h1>' })],
])('Google is offered as soon as a server that %s at first says so', async (_, reply) => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onTestFinished(() => void vi.useRealTimers())
  website()
  rust.http['GET /public/site'] = reply
  await start()
  await screen.findByText('Sign in to continue')
  await act(() => vi.advanceTimersByTimeAsync(3_000))
  expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument()
  rust.http['GET /public/site'] = () => ({ body: SITE })
  await act(() => vi.advanceTimersByTimeAsync(5_000))
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
})

test('somebody without a password comes back after the session has ended', async () => {
  const { agree, fail } = website()
  const signedIn = { accessToken: 'session-0', user: (await import('../test/rust')).USER }
  rust.auth = signedIn
  const user = await start()
  await pill()
  await act(() => rust.emit('session-changed', { auth: null, expired: true }))
  rust.auth = null
  expect(await screen.findByText(/^Your session ended/)).toBeInTheDocument()
  expect(await screen.findByText('or with your password')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Continue with Google' }))
  await fail('Windows could not open your browser.')
  expect(await screen.findByText('Windows could not open your browser.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Continue with Google' }))
  await agree()
  await waitFor(async () => expect(within(await pill()).getByRole('status')).toHaveTextContent('Waiting for input'))
})

test('signing in happens in the bar', async () => {
  const signedIn = rust.auth
  rust.auth = null
  rust.commands.session_sign_in = () => {
    rust.auth = signedIn
    return { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' }
  }
  rust.http['GET /public/site'] = () => ({ body: { signup_enabled: true, website_url: 'http://localhost:5200' } })
  const user = await start()
  expect(await screen.findByText('Sign in to continue')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Make a free one on the website' })).toHaveAttribute('href', 'http://localhost:5200/signup')
  // This server does not say that it offers it.
  expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Hide Party' }))
  expect(rust.called('panel_hide')).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Log in' }))
  await user.type(screen.getByLabelText('Email'), 'asha@example.com')
  await user.type(screen.getByLabelText('Password'), 'secret')
  await user.click(screen.getByRole('button', { name: 'Log in' }))
  expect(await pill()).toBeInTheDocument()
})
