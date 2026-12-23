import { screen, waitFor, within } from '@testing-library/react'
import {
  budget,
  budgets,
  fail,
  page,
  settings,
  usageRecord,
  usageSummary,
  usageTotals,
  user as person,
} from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'
import { toBuckets } from './spending-chart'

const totals = usageTotals({
  requests: 3,
  succeeded: 2,
  failed: 1,
  input_tokens: 80,
  output_tokens: 420,
  total_tokens: 500,
  estimated_cost: '1.5',
  requests_without_cost: 1,
  average_latency_ms: 900,
})
const filled = usageSummary({
  totals,
  by_provider: [{ id: 'provider-1', name: 'Google Gemini', totals }],
  by_model: [{ id: 'model-1', name: 'Gemini Flash', totals }],
  by_user: [{ id: 'user-1', name: 'asha@example.com', totals }],
  by_task: [{ task_type: 'GENERAL_TEXT', category: 'SUMMARIZE', totals }],
  by_day: [{ day: '2026-12-19', totals }],
})
const base = {
  'GET /settings': settings(),
  'GET /budgets': budgets(budget()),
  'GET /usage/summary': filled,
  'GET /usage': page([usageRecord()]),
  'GET /users': page([person()]),
}

test('an unused system shows its budget and no invented usage', async () => {
  openApp('/usage', { ...base, 'GET /usage/summary': usageSummary() })
  expect(await screen.findByText('No requests in this period')).toBeInTheDocument()
  expect(await screen.findByText('₹377.10 left')).toBeInTheDocument()
  expect(screen.getByRole('meter', { name: 'Everyone together, this month' })).toHaveAttribute(
    'aria-valuetext',
    '₹120.50 of ₹500.00 used',
  )
  expect(screen.queryByRole('heading', { name: 'Requests' })).not.toBeInTheDocument()
})

test('budgets and usage fail separately', async () => {
  const { server, user } = openApp('/usage', {
    ...base,
    'GET /budgets': () => fail(500, 'internal_error', 'It broke.'),
    'GET /usage/summary': () => fail(500, 'internal_error', 'It broke.'),
  })
  expect(await screen.findByText('The budgets could not be loaded')).toBeInTheDocument()
  expect(await screen.findByText('The usage could not be loaded')).toBeInTheDocument()
  server.on('GET /budgets', budgets())
  await user.click(screen.getAllByRole('button', { name: 'Try again' })[0]!)
  expect(await screen.findByText(/Nothing limits what everyone spends/)).toBeInTheDocument()
})

test('shows totals, says what is not known, and explains one request', async () => {
  const { server, user } = openApp('/usage', {
    ...base,
    'GET /usage': page([
      usageRecord({
        used_fallback: true,
        attempts: [
          { provider: 'OpenAI', model: 'gpt', error: 'RATE_LIMITED', latency_ms: 120 },
          { provider: 'Google Gemini', model: 'gemini-flash', error: null, latency_ms: 800 },
        ],
      }),
    ]),
  })
  expect(await screen.findByText('Without 1 request whose cost is not known')).toBeInTheDocument()
  expect(screen.getByText('80 in, 420 out')).toBeInTheDocument()
  expect(await screen.findByText('By a fallback model')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Details of the request/ }))
  expect(screen.getByText('OpenAI, gpt: Too many requests after 120 ms')).toBeInTheDocument()
  expect(screen.getByText('Google Gemini, gemini-flash: Answered after 800 ms')).toBeInTheDocument()

  expect(screen.getByText('Instructions text.summarize@1')).toBeInTheDocument()

  await chooseOption(user, screen.getByRole('combobox', { name: 'Kind of request' }), 'Text: Summarize')
  await waitFor(() => expect(server.calls('GET /usage').at(-1)?.query).toMatchObject({ task_type: 'GENERAL_TEXT', category: 'SUMMARIZE' }))
  await chooseOption(user, screen.getByRole('combobox', { name: 'Result' }), 'Failed')
  await waitFor(() => expect(server.calls('GET /usage').at(-1)?.query.status).toBe('FAILED'))
  await chooseOption(user, screen.getByRole('combobox', { name: 'Period' }), 'Last 7 days')
  await waitFor(() => {
    const { since } = server.calls('GET /usage/summary').at(-1)!.query
    expect(Math.round((Date.now() - Date.parse(since!)) / 86_400_000)).toBe(7)
  })
})

test('a coding request shows its language and that nothing was run', async () => {
  const coding = { task_type: 'CODING', category: 'DEBUG', language: 'C++', code_check: 'SYNTAX_OK' } as const
  const { user } = openApp('/usage', { ...base, 'GET /usage': page([usageRecord(coding)]) })
  expect(await screen.findByText('Coding: Fix an error')).toBeInTheDocument()
  expect(screen.getByText('C++')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Details of the request/ }))
  expect(screen.getByText('No syntax error found')).toBeInTheDocument()
  expect(screen.getByText('Never compiled or run')).toBeInTheDocument()
})

test('the chart can be read with the keyboard and as a table', async () => {
  const { user } = openApp('/usage', base)
  const chart = await screen.findByRole('group', { name: /^Estimated cost/ })
  expect(screen.getByText('Highest: ₹1.50 on 19 Dec')).toBeInTheDocument()
  chart.focus()
  await user.keyboard('{ArrowLeft}')
  expect(screen.getByText(/^on 19 Dec|on 19 Dec$/)).toHaveTextContent('₹1.50 on 19 Dec')
  await chooseOption(user, screen.getByRole('combobox', { name: 'Show in the chart' }), 'Tokens')
  await user.click(screen.getByRole('button', { name: 'Show as table' }))
  expect(within(screen.getByRole('table', { name: 'Tokens' })).getByRole('row')).toHaveTextContent('19 Dec500')
})

test('buckets fill the gaps, follow the timezone and turn into months', () => {
  const cost = (value: { estimated_cost: string | number }) => Number(value.estimated_cost)
  expect(toBuckets(filled, cost).map(({ key, value }) => [key, value])).toEqual([
    ['2026-12-17', 0],
    ['2026-12-18', 0],
    ['2026-12-19', 1.5],
    ['2026-12-20', 0],
  ])
  const year = { ...filled, since: '2026-01-10T00:00:00Z' }
  const months = toBuckets(year, cost)
  expect(months).toHaveLength(12)
  expect(months.at(-1)).toMatchObject({ label: 'Dec 2026', value: 1.5 })
})

test('saves every budget as one set and keeps what it did not change', async () => {
  const { server, user } = openApp('/usage', {
    ...base,
    'GET /budgets': budgets(budget(), budget({ id: 'b2', scope: 'USER_DEFAULT', period: 'DAILY', amount: '20', status: null, warning_threshold_percent: 50 })),
    'PUT /budgets': budgets(budget()),
  })
  await user.click(await screen.findByRole('button', { name: 'Change budgets' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Change budgets' }))
  const everyone = within(dialog.getByRole('group', { name: 'Everyone together' })).getByLabelText('A month')
  expect(everyone).toHaveValue('500')
  await user.clear(everyone)
  await user.type(everyone, '7x')
  await user.click(dialog.getByRole('button', { name: 'Save budgets' }))
  expect(await dialog.findByText('Enter an amount in rupees, such as 500.')).toBeInTheDocument()
  await user.clear(everyone)
  await user.type(everyone, '750')

  await user.click(dialog.getByRole('button', { name: 'Add a limit for one person' }))
  await user.click(dialog.getByRole('combobox', { name: 'User' }))
  await user.click(await screen.findByRole('option', { name: /Asha Rao/ }))
  await user.type(dialog.getByLabelText('Amount'), '50')
  await user.click(dialog.getByRole('button', { name: 'Save budgets' }))
  expect(await screen.findByText('Budgets saved')).toBeInTheDocument()
  expect(server.calls('PUT /budgets')[0]?.body).toEqual({
    limits: [
      { scope: 'GLOBAL', period: 'MONTHLY', amount: '750', user_id: null, warning_threshold_percent: 80, is_enabled: true },
      { scope: 'USER_DEFAULT', period: 'DAILY', amount: '20', user_id: null, warning_threshold_percent: 50, is_enabled: true },
      { scope: 'USER', period: 'MONTHLY', amount: '50', user_id: 'user-1', warning_threshold_percent: 80, is_enabled: true },
    ],
  })
})
