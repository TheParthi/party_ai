import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { followOtherPages, restoreSession } from '@/api/session'
import { followSession } from '@/panel/workspace'
import { App } from './app'
import { checkConnection } from './connection'
import { loadSettings } from './settings'
import { Rust } from './test/rust'

let rust: Rust
beforeEach(() => {
  rust = new Rust()
  // As wide as the window is at first.
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: query.includes('min-width'), media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
  )
})

async function open() {
  followOtherPages()
  onTestFinished(followSession())
  await loadSettings()
  await restoreSession()
  render(<App />)
  return userEvent.setup()
}
const places = () => screen.findByRole('navigation', { name: 'Places' })

test('the first start checks the server, then leads to signing in', async () => {
  rust.auth = null
  rust.settings.welcomed = false
  const user = await open()
  expect(await screen.findByText('This server answers.')).toBeInTheDocument()
  expect(screen.getByRole('switch', { name: /Start with Windows/ })).not.toBeChecked()
  expect(screen.getByRole('switch', { name: /Shortcuts in every program/ })).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Continue to sign in' }))
  expect(await screen.findByRole('heading', { name: 'Sign in to Party' })).toBeInTheDocument()
  expect(rust.called('settings_change')).toEqual([{ change: { welcomed: true } }])
  expect(rust.called('shortcuts_turn')).toEqual([{ on: true }])
  await waitFor(() => expect(rust.called('begin')).toHaveLength(1))
})

test('the first start leaves the keys alone when the user says so', async () => {
  rust.auth = null
  rust.settings.welcomed = false
  const user = await open()
  await user.click(await screen.findByRole('switch', { name: /Shortcuts in every program/ }))
  await user.click(screen.getByRole('button', { name: 'Continue to sign in' }))
  await waitFor(() => expect(rust.called('begin')).toHaveLength(1))
  expect(rust.called('shortcuts_turn')).toHaveLength(0)
})

test('signing in shows what the server refused, and how long to wait', async () => {
  rust.auth = null
  rust.commands.session_sign_in = () => ({
    status: 429,
    headers: { 'retry-after': '120', 'content-type': 'application/json' },
    body: '{"error":{"code":"rate_limited","message":"Too many"}}',
  })
  const user = await open()
  await user.type(screen.getByLabelText('Email'), 'asha@example.com')
  await user.type(screen.getByLabelText('Password'), 'secret')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText('Too many sign-in attempts. Try again in 2 minutes.')).toBeInTheDocument()
})

test('every place opens, and requests carry only the label of the token', async () => {
  rust.http['GET /assistant/models'] = () => ({
    body: [
      { task_type: 'GENERAL_TEXT', provider: 'Local', model: 'Small', is_fallback: false },
      { task_type: 'GENERAL_TEXT', provider: 'Other', model: 'Large', is_fallback: true },
    ],
  })
  const user = await open()
  await user.click(within(await places()).getByRole('button', { name: 'Models' }))
  expect(await screen.findByRole('heading', { name: 'Models' })).toHaveFocus()
  expect(await screen.findByText('If it fails: Large from Other')).toBeInTheDocument()
  expect(screen.getAllByText('Not set up')).toHaveLength(2)
  await user.click(within(await places()).getByRole('button', { name: 'Shortcuts' }))
  expect(await screen.findByText('Ctrl+N')).toBeInTheDocument()
  expect(rust.requests.length).toBeGreaterThan(1)
  expect(new Set(rust.requests.map(({ token }) => token))).toEqual(new Set(['session-1']))
})

test('usage shows the budgets and what an exhausted one means', async () => {
  const totals = { requests: 3, succeeded: 3, failed: 0, cancelled: 0, rejected: 0, input_tokens: 10, output_tokens: 20, total_tokens: 30, estimated_cost: '1.5', requests_without_cost: 1, budget_charge: '2', fallback_requests: 0, average_latency_ms: 5 }
  const budget = { period: 'MONTHLY', amount: '100', used: '100', reserved: '0', remaining: '0', currency: 'INR', warning_threshold_percent: 80, resets_at: '2027-01-01T00:00:00Z' }
  rust.http['GET /assistant/usage'] = () => ({
    body: {
      since: '2026-12-01T00:00:00Z',
      currency: 'INR',
      totals,
      by_provider: [],
      by_model: [{ id: null, name: 'Small', totals }],
      budgets: [
        { ...budget, scope: 'USER', state: 'EXHAUSTED' },
        { ...budget, scope: 'GLOBAL', state: 'OK', used: '40', remaining: '60' },
      ],
    },
  })
  rust.auth = { ...rust.auth!, user: { ...rust.auth!.user, role: 'ADMIN' } }
  const user = await open()
  await user.click(within(await places()).getByRole('button', { name: 'Usage' }))
  expect(await screen.findByRole('heading', { name: 'About ₹1.50 this month' })).toBeInTheDocument()
  expect(screen.getByRole('meter', { name: 'You, this month' })).toHaveAttribute('aria-valuetext', '₹100.00 of ₹100.00 used')
  expect(screen.getByText(/New questions are refused until/)).toBeInTheDocument()
  expect(screen.getByText(/₹60.00 left/)).toBeInTheDocument()
})

test('says when the server is gone, keeps what was typed, and reads again when it is back', async () => {
  const user = await open()
  await places()
  await user.type(await screen.findByLabelText('Your question'), 'half a quest')
  const health = rust.http['GET /health']!
  rust.http['GET /health'] = () => null
  await act(checkConnection)
  expect(screen.getByRole('alert')).toHaveTextContent('Your server does not answer.')
  expect(screen.getByText('Not connected')).toBeInTheDocument()
  expect(screen.getByLabelText('Your question')).toHaveValue('half a quest')
  rust.http['GET /health'] = health
  const before = rust.requests.length
  await user.click(screen.getByRole('button', { name: 'Try now' }))
  expect(await screen.findByText('Connected')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await waitFor(() => expect(rust.requests.length).toBeGreaterThan(before + 1))
})

test('an expired session in another window keeps the unsent question', async () => {
  const user = await open()
  await user.type(await screen.findByLabelText('Your question'), 'unsent')
  const signedIn = rust.auth
  await act(() => rust.emit('session-changed', { auth: null, expired: true }))
  expect(await screen.findByText(/Your session ended/)).toBeInTheDocument()
  await act(() => rust.emit('session-changed', { auth: { ...signedIn, accessToken: 'session-2' }, expired: false }))
  expect(await screen.findByLabelText('Your question')).toHaveValue('unsent')
})

test('a captured area is fetched once and waits as a picture', async () => {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 40, height: 30, close() {} }))
  onTestFinished(() => void vi.unstubAllGlobals())
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).buffer
  rust.commands.capture_picture = () => png
  await open()
  await places()
  await act(() => rust.emit('intent', { kind: 'captured', capture: 7, width: 40, height: 30 }))
  expect(await screen.findByText('Picture of the screen')).toBeInTheDocument()
  expect(rust.called('capture_picture')).toEqual([{ id: 7 }])
})

test('closing asks once what it should do', async () => {
  const user = await open()
  await places()
  await act(() => rust.emit('close-requested', null))
  await user.click(await screen.findByRole('button', { name: 'Keep it running' }))
  expect(rust.called('close_main')).toEqual([{ keepRunning: true }])
})

test('keys work in the window, but not behind a dialog', async () => {
  const user = await open()
  await places()
  await user.keyboard('{Alt>}2{/Alt}')
  expect(screen.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('{Control>},{/Control}')
  expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
  await act(() => rust.emit('close-requested', null))
  await screen.findByRole('dialog')
  await user.keyboard('{Control>}h{/Control}')
  expect(screen.queryByRole('heading', { name: 'Conversations', hidden: true })).not.toBeInTheDocument()
})

test('the microphone is chosen and tested, and a test says why it cannot run', async () => {
  rust.commands.microphones = () => [{ id: 'wasapi:1', name: 'Headset', isDefault: true }]
  const user = await open()
  await user.click(within(await places()).getByRole('button', { name: 'Speech' }))
  rust.commands.microphone_test_start = (args) => {
    ;(args.levels as { onmessage: (level: number) => void }).onmessage(0.6)
  }
  await user.click(await screen.findByRole('button', { name: 'Test the microphone' }))
  await waitFor(() => expect(screen.getByRole('meter', { name: 'Loudness' })).toHaveAttribute('aria-valuetext', 'Heard'))
  await user.click(screen.getByRole('button', { name: 'Stop the test' }))
  expect(rust.called('microphone_test_stop')).toHaveLength(1)
  rust.commands.microphone_test_start = () => Promise.reject('Windows does not let desktop apps use the microphone.')
  await user.click(screen.getByRole('button', { name: 'Test the microphone' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Windows does not let')
})
