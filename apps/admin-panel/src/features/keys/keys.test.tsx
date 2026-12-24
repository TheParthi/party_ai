import { screen, waitFor, within } from '@testing-library/react'
import type { Schema } from '@quickassist/shared-types'
import { provider } from '@/test/mock-api'
import { openApp } from '@/test/render-app'
import { whatIsLeft } from './left'

const NOW = Date.parse('2026-12-24T10:00:00Z')

const quota = (changes: Partial<Schema<'QuotaOut'>> = {}): Schema<'QuotaOut'> => ({
  requests_limit: 1000,
  requests_left: 62,
  requests_reset_at: '2099-12-24T19:00:00Z',
  tokens_limit: 8000,
  tokens_left: 6100,
  tokens_reset_at: '2026-12-24T09:00:00Z',
  seen_at: '2026-12-24T09:00:00Z',
  runs_out_at: '2099-12-24T15:30:00Z',
  ...changes,
})

const key = (changes: Partial<Schema<'KeyTracking'>> = {}): Schema<'KeyTracking'> => ({
  provider_id: 'provider-1',
  provider_name: 'Groq',
  type_name: 'Groq',
  masked_hint: '••••4821',
  added_at: '2026-12-04T10:00:00Z',
  is_enabled: true,
  connection_status: 'HEALTHY',
  last_failure_at: null,
  last_failure_category: null,
  last_used_at: '2026-12-24T09:59:00Z',
  calls_today: 38,
  calls_last_hour: 9,
  calls: 400,
  failed: 20,
  rate_limited: 12,
  input_tokens: 100_000,
  output_tokens: 40_000,
  cost: '120.50',
  requests_without_cost: 0,
  cost_per_day: '6.20',
  credit: null,
  models: [{ identifier: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B', calls_today: 38, calls: 380, failed: 20, rate_limited: 12, quota: quota() }],
  users: [{ user_id: 'user-1', email: 'asha@example.com', requests: 168, tokens: 90_000, cost: '80.25' }],
  days: [
    { day: '2026-12-23', calls: 20, failed: 1, tokens: 9000, cost: '5.00' },
    { day: '2026-12-24', calls: 38, failed: 2, tokens: 12_000, cost: '7.40' },
  ],
  ...changes,
})
const tracked = (...keys: Schema<'KeyTracking'>[]) => ({ timezone: 'Asia/Kolkata', keys })
const credit = { amount: '500.00', currency: 'INR' as const, since: '2026-12-04T10:00:00Z', spent: '120.50', left: '379.50', runs_out_at: '2099-01-14T00:00:00Z' }

test('what ends first comes first, and a period that is over counts as filled up again', () => {
  const left = whatIsLeft(key({ credit: { ...credit, runs_out_at: null } }), NOW)
  expect(left.map((one) => [one.of, one.text])).toEqual([
    ['GPT-OSS 120B', '62 of 1,000 requests'],
    ['Credit', '₹379.50 of ₹500.00'],
    ['GPT-OSS 120B', '8,000 of 8,000 tokens'],
  ])
  expect(whatIsLeft(key({ models: [] }), NOW)).toEqual([])
})

test('the list says what is left of each key and when it runs out', async () => {
  openApp('/keys', { 'GET /providers': [provider({ name: 'Groq' }), provider({ id: 'provider-2', name: 'Claude' })], 'GET /tracking/keys': tracked(key()) })
  const row = await screen.findByRole('row', { name: /Groq/ })
  await waitFor(() => expect(row).toHaveTextContent('62 of 1,000 requests'))
  expect(row).toHaveTextContent('on 24 December')
  expect(within(row).getByRole('link', { name: 'Groq' })).toHaveAttribute('href', '/keys/provider-1')
  expect(screen.getByRole('row', { name: /Claude/ })).not.toHaveTextContent('Not known')
})

test('one key shows its limits, its use and who uses it', async () => {
  openApp('/keys/provider-1', { 'GET /tracking/keys': tracked(key()) })
  expect(await screen.findByRole('heading', { name: 'GPT-OSS 120B runs out on 24 December' })).toBeInTheDocument()
  expect(screen.getByRole('meter', { name: 'GPT-OSS 120B, requests' })).toHaveAttribute('aria-valuetext', '938 of 1,000 requests used')
  expect(screen.getByText(/20 failed \(5%\), 12 of them because a limit was reached/)).toBeInTheDocument()
  expect(screen.getByRole('group', { name: /^Calls\. Use the arrow keys/ })).toBeInTheDocument()
  expect(screen.getByRole('row', { name: /asha@example.com 168 90,000 ₹80.25/ })).toBeInTheDocument()
})

test('the credit is entered, and what is left is shown', async () => {
  const { server, user: actor } = openApp('/keys/provider-1', {
    'GET /tracking/keys': tracked(key()),
    'PUT /tracking/keys/provider-1/credit': tracked(key({ credit })),
  })
  await actor.click(await screen.findByRole('button', { name: 'Enter credit' }))
  await actor.type(await screen.findByRole('textbox', { name: 'Amount' }), '5')
  await actor.click(screen.getByRole('button', { name: 'Save credit' }))
  await waitFor(() => expect(server.calls('PUT /tracking/keys/provider-1/credit')[0]?.body).toEqual({ amount: '5', currency: 'USD' }))
  expect(await screen.findByRole('meter', { name: 'Credit at Groq' })).toHaveAttribute('aria-valuetext', '₹120.50 of ₹500.00 used')
  expect(screen.getByText(/lasts until 14 January/)).toBeInTheDocument()
})

test('a key that was never used and one that does not exist', async () => {
  const unused = key({ calls: 0, calls_today: 0, failed: 0, rate_limited: 0, last_used_at: null, models: [], users: [], days: [{ day: '2026-12-24', calls: 0, failed: 0, tokens: 0, cost: '0' }] })
  const { router } = openApp('/keys/provider-1', { 'GET /tracking/keys': tracked(unused) })
  expect(await screen.findByRole('heading', { name: 'Not used yet' })).toBeInTheDocument()
  expect(screen.getByText('Not used in the last 30 days.')).toBeInTheDocument()
  await router.navigate('/keys/other')
  expect(await screen.findByText('This provider has no API key')).toBeInTheDocument()
})
