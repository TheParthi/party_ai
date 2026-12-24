import { screen, waitFor, within } from '@testing-library/react'
import { auditEntry, fail, overview, settings } from '@/test/mock-api'
import { openApp } from '@/test/render-app'

const month = {
  ...overview().month,
  requests: 12,
  succeeded: 9,
  failed: 2,
  rejected: 1,
  total_tokens: 123456,
  estimated_cost: '87.7',
  requests_without_cost: 2,
}
const budget = {
  period: 'MONTHLY' as const,
  amount: '500.00',
  used: '91.25',
  reserved: '0',
  remaining: '408.75',
  currency: 'INR' as const,
  warning_threshold_percent: 80,
  state: 'OK' as const,
  runs_out_at: null,
  resets_at: new Date(2027, 0, 1).toISOString(),
}

test('shows that it is loading', async () => {
  openApp('/', { 'GET /overview': () => new Promise(() => {}) })
  expect(await screen.findByText('Loading the overview')).toBeInTheDocument()
})

test('a new installation says what is missing and shows no invented figures', async () => {
  openApp('/')
  expect(await screen.findByRole('heading', { name: 'No monthly budget is set' })).toBeInTheDocument()
  expect(screen.getByText('No requests this month')).toBeInTheDocument()
  expect(screen.getByText('No provider is set up')).toBeInTheDocument()
  expect(screen.queryByText('Estimated spending')).not.toBeInTheDocument()
})

test('shows budget, requests, costs that are unknown, health and activity', async () => {
  openApp('/', {
    'GET /overview': overview({
      month,
      monthly_budget: budget,
      providers: { total: 1, configured: 1, enabled: 1 },
      provider_health: [
        {
          id: 'p1',
          name: 'Gemini',
          is_enabled: true,
          connection_status: 'FAILING',
          last_test_at: null,
          last_test_latency_ms: null,
          last_success_at: null,
          last_failure_category: 'QUOTA_EXHAUSTED',
        },
      ],
      recent_activity: [auditEntry({ action: 'user.role_changed' })],
    }),
  })
  expect(
    await screen.findByRole('heading', {
      name: '₹408.75 left until 1 January',
    }),
  ).toBeInTheDocument()
  expect(screen.getByRole('meter', { name: 'Monthly budget' })).toHaveAttribute(
    'aria-valuetext',
    '₹91.25 of ₹500.00 used',
  )
  expect(screen.getByText('12 requests')).toBeInTheDocument()
  expect(within(screen.getByRole('row', { name: /Succeeded/ })).getByText('9')).toBeInTheDocument()
  expect(screen.getByText('1,23,456')).toBeInTheDocument()
  expect(screen.getByText(/The cost of 2 requests is not known/)).toBeInTheDocument()
  expect(screen.getByText('Quota exhausted')).toBeInTheDocument()
  expect(screen.getByText('Changed role')).toBeInTheDocument()
})

test('a used-up budget says what stops', async () => {
  openApp('/', {
    'GET /overview': overview({
      month,
      monthly_budget: {
        ...budget,
        used: '500',
        remaining: '0',
        state: 'EXHAUSTED',
      },
    }),
  })
  expect(
    await screen.findByRole('heading', {
      name: 'The monthly budget is used up',
    }),
  ).toBeInTheDocument()
  expect(screen.getByText(/New AI requests are refused until 1 January/)).toBeInTheDocument()
})

test.each([
  ['LIVE', null, true, 'Takes real money', null],
  ['LIVE', 'KEYS_REFUSED', true, 'Razorpay refuses the keys', 'See what helps'],
  ['TEST', 'NOT_REACHED', true, 'Razorpay does not answer as it should', 'See what helps'],
  ['LIVE', 'KEYS_REFUSED', false, 'Turned off', null],
  ['OFF', null, true, 'Not set up', 'Set up Razorpay'],
] as const)('paying on the website, %s %s, switch %s: %s', async (mode, problem, on, state, way) => {
  const { router, user: actor } = openApp('/', {
    'GET /settings': settings({ online_payment_enabled: on }),
    'GET /payments/status': { mode, problem },
  })
  const setup = await screen.findByRole('region', { name: 'Setup' })
  expect(await within(setup).findByText(state)).toBeInTheDocument()
  if (!way) return expect(within(setup).queryByRole('link', { name: /what helps|Razorpay/ })).not.toBeInTheDocument()
  await actor.click(within(setup).getByRole('link', { name: way }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/plans'))
})

test('an error shows the request ID and can be retried', async () => {
  const { server, user: actor } = openApp('/', {
    'GET /overview': () => fail(400, 'broken', 'It broke.'),
  })
  expect(await screen.findByText('Request ID for the logs: req-test-1')).toBeInTheDocument()
  server.on('GET /overview', overview())
  await actor.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('No provider is set up')).toBeInTheDocument()
})
